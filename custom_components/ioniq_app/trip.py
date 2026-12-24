"""Überwachung der laufenden Fahrt: Akkustand mitrechnen, bei Abweichung neu planen, Mitteilungen schicken.

Der Akkustand vom Auto kommt nur alle paar Minuten oder gar nicht. Dazwischen rechnet die App mit dem
Verbrauchsprofil der Route und gleicht es mit jedem echten Wert ab.
"""

import asyncio
import logging
import math
import time
from bisect import bisect_left

from . import energy
from .geo import dist, interp, project
from .bridge import BridgeError
from .planner import PlanError, gmaps

LOG = logging.getLogger("ioniq.trip")
OFF_ROUTE_M = 900
COOLDOWN = 180
MAX_AGE = 14 * 3600


def clamp(x, lo, hi):
    return max(lo, min(hi, x))


class Trip:
    def __init__(self, store, planner, providers, car, bridge, clock=time.time):
        self.store, self.planner, self.providers, self.car, self.bridge, self.clock = store, planner, providers, car, bridge, clock
        self.t = store.get("trip")
        self._lock = asyncio.Lock()

    @property
    def active(self):
        return bool(self.t)

    def save(self):
        if self.t:
            self.store.put("trip", self.t)
        else:
            self.store.drop("trip")

    # ---------- Start und Ende ----------

    async def start(self, plan):
        now = self.clock()
        self.t = {
            "plan": plan, "dest": plan["to"], "started": now, "status": "drive", "leg": 0, "s": 0.0, "pos": None,
            # m0: neutrale Modell-Energie bis zum Beginn des aktuellen Plans, log: [Zeit, Modell-Energie]
            "m0": 0.0, "log": [[now, 0.0]], "soc": {"v": plan["soc"], "ts": now, "m": 0.0, "src": "start"}, "anchor": {"v": plan["soc"], "m": 0.0},
            "f0": plan["factor"], "factor": plan["factor"], "acc": [0.0, 0.0], "total": [0.0, 0.0], "km0": 0.0,
            "off": 0, "near": 0, "charge": None, "last_plan": now, "floor": None, "sent": {}, "events": [], "exclude": [], "skip_hits": 0,
            "fix": [plan["from"]["lat"], plan["from"]["lon"]],
        }
        self.event("start", f"Los nach {plan['to'].get('name', 'Ziel')}")
        self.save()
        n = self.store.settings["notify"]
        if n["high_accuracy"]:
            await self.command("command_high_accuracy_mode", {"command": "turn_on"})
            await self.command("command_high_accuracy_mode", {"command": "high_accuracy_set_update_interval", "high_accuracy_update_interval": 20})
        return self.view()

    async def stop(self, text="Fahrt beendet", arrived=False):
        if not self.t:
            return
        t = self.t
        real, model = t["total"]
        if model >= 4:
            km = max(1.0, (t["km0"] + t["s"]) / 1000) * min(1.0, model / max(model, self.model(t["s"])))
            self.car.add_drive(t["started"], self.clock(), km, real, model, t["plan"]["weather"]["temp"], t["dest"].get("name") or "Ziel")
        self.store.put("last_trip", {"dest": t["dest"], "ended": self.clock(), "text": text, "arrived": arrived, "events": t["events"][-12:]})
        self.t = None
        self.save()
        if self.store.settings["notify"]["high_accuracy"]:
            await self.command("command_high_accuracy_mode", {"command": "turn_off"})

    def event(self, kind, text):
        self.t["events"] = (self.t["events"] + [{"ts": self.clock(), "kind": kind, "text": text}])[-40:]
        self.store.log("trip", text)

    # ---------- Rechnen ----------

    @property
    def track(self):
        return self.t["plan"]["_track"]

    def kwh(self, s):
        return interp(self.track["cum"], self.track["kwh"], s)

    def secs(self, s):
        return interp(self.track["cum"], self.track["secs"], s)

    @property
    def end(self):
        return self.track["cum"][-1]

    def model(self, s):
        """Neutrale Modell-Energie seit Fahrtbeginn, unabhängig vom gerade gültigen Plan."""
        return self.t["m0"] + self.kwh(s) / self.t["plan"]["factor"]

    @property
    def corr(self):
        """Verbrauch auf dieser Fahrt im Verhältnis zum aktuellen Plan."""
        return self.t["factor"] / self.t["plan"]["factor"]

    def pct(self, a, b):
        """Prozentpunkte von Meter a bis Meter b mit dem Verbrauch dieser Fahrt."""
        return (self.kwh(b) - self.kwh(a)) * self.corr / self.track["cap"] * 100

    def soc_now(self):
        t = self.t
        if t["status"] == "charge":
            c = t["charge"]
            veh = self.planner.vehicle()
            mins = max(0.0, (self.clock() - c["ts"]) / 60 - c["wait"])
            chill = energy.battery_factor(t["plan"]["weather"]["temp"], self.store.settings["plan"]["precondition"])
            return min(100.0, energy.soc_after(veh, c["kw"], c["v"], mins, chill))
        return clamp(t["soc"]["v"] - (self.model(t["s"]) - t["soc"]["m"]) * t["factor"] / self.track["cap"] * 100, 0, 100)

    def next_stop(self):
        stops = self.t["plan"]["stops"]
        return stops[self.t["leg"]] if self.t["leg"] < len(stops) else None

    def target(self, i):
        """Ladeziel am Stopp i mit dem aktuellen Verbrauch."""
        stops, p = self.t["plan"]["stops"], self.store.settings["plan"]
        last = i + 1 >= len(stops)
        reserve = self.t["plan"]["arrival_target"] if last else p["min_stop_soc"]
        need = self.pct(stops[i]["s"], self.end if last else stops[i + 1]["s"]) + reserve
        return int(clamp(math.ceil(max(need, 0 if last else stops[i]["soc1"])), 0, 100))

    # ---------- Eingaben ----------

    async def position(self, lat, lon, acc=30, ts=None, src="app"):
        if not self.t:
            return None
        ts = min(ts or self.clock(), self.clock() + 5)
        if acc and acc > 400:
            return self.view()
        old = self.t["pos"]
        if old and ts <= old["ts"]:
            return self.view()
        self.t["pos"] = {"lat": lat, "lon": lon, "ts": ts, "acc": acc, "src": src}
        async with self._lock:
            await self._moved()
        return self.view()

    async def manual_soc(self, value):
        if not self.t:
            return None
        async with self._lock:
            self._reading(float(value), self.clock(), "Eingabe")
            await self._judge()
        self.save()
        return self.view()

    async def tick(self):
        """Regelmäßig aufrufen: Handy- und Autoposition holen, Akkustand abgleichen, prüfen."""
        if not self.t:
            return
        now = self.clock()
        t = self.t
        if now - t["started"] > MAX_AGE or t["pos"] and now - t["pos"]["ts"] > 3 * 3600:
            await self.stop("Fahrt beendet, seit Stunden keine Position")
            return
        best = None
        phone = self.car.phone()
        if phone and phone["tracker"]:
            got = self.car.tracker(phone["tracker"])
            if got:
                best = (got[2], got[0], got[1], got[3], "Handy")
        c = self.car.state or {}
        if c.get("lat") is not None and c.get("pos_ts") and (best is None or c["pos_ts"] > best[0]):
            best = (c["pos_ts"], c["lat"], c["lon"], 30, "Auto")
        async with self._lock:
            if best and best[0] > max(t["started"] - 60, (t["pos"] or {}).get("ts", 0)) and best[3] <= 400:
                t["pos"] = {"lat": best[1], "lon": best[2], "ts": best[0], "acc": best[3], "src": best[4]}
                await self._moved(judge=False)
            if self.t and c.get("soc") is not None and c.get("soc_ts") and c["soc_ts"] > t["soc"]["ts"] + 20:
                self._reading(c["soc"], c["soc_ts"], "Auto")
            if self.t:
                await self._judge()
        self.save()

    def _reading(self, value, ts, src):
        """Echter Akkustand. Zwei echte Werte in derselben Etappe ergeben den Verbrauch dieser Fahrt."""
        t = self.t
        if t["status"] == "charge":
            t["charge"] |= {"v": value, "ts": ts, "wait": 0.0, "src": src}
            t["soc"] = {"v": value, "ts": ts, "m": self.model(t["s"]), "src": src}
            return
        log = t["log"]
        m = interp([x[0] for x in log], [x[1] for x in log], ts) if len(log) > 1 else log[-1][1]
        cap, anchor = self.track["cap"], t["anchor"]
        if anchor is None or value > anchor["v"] + 2:
            t["anchor"] = {"v": value, "m": m}
        elif m - anchor["m"] >= 1.2:
            used, model = max(0.0, (anchor["v"] - value) / 100 * cap), m - anchor["m"]
            fade = min(1.0, 10 / max(0.1, t["acc"][1]))  # die letzten rund 60 km zählen am meisten
            t["acc"] = [t["acc"][0] * fade + used, t["acc"][1] * fade + model]
            t["total"] = [t["total"][0] + used, t["total"][1] + model]
            t["factor"] = round(clamp((2.0 * t["f0"] + t["acc"][0]) / (2.0 + t["acc"][1]), 0.6 * t["f0"], 1.9 * t["f0"]), 4)
            t["anchor"] = {"v": value, "m": m}
        t["soc"] = {"v": value, "ts": ts, "m": m, "src": src}

    async def _moved(self, judge=True):
        """Neue Position auf die Route legen."""
        t = self.t
        p = (t["pos"]["lat"], t["pos"]["lon"])
        tr = self.track
        pts, cum = tr["pts"], tr["cum"]
        # Hin- und Rückweg liegen oft auf derselben Straße. Deshalb nur so weit vorausschauen, wie das Auto gekommen sein kann.
        moved = dist(t["fix"], p)
        lo = max(0, bisect_left(cum, t["s"] - 2000) - 1)
        reach = t["s"] + 1.8 * moved + 2500
        s, off, _ = project(p, pts, cum, lo, bisect_left(cum, reach) + 1)
        if s > reach:
            s, off = t["s"], OFF_ROUTE_M + 1.0
        t["fix"] = p
        t["offset"] = round(off)
        stop = self.next_stop()
        d_stop = dist(p, (stop["lat"], stop["lon"])) if stop else 1e9
        if t["status"] == "charge":
            if stop and d_stop > 900:
                self._leave(t["pos"]["ts"])
            else:
                if judge:
                    await self._judge()
                return
        elif stop and d_stop < 350:
            t["near"] += 1
            if t["near"] >= 2:
                self._arrive(stop, t["pos"]["ts"])
                if judge:
                    await self._judge()
                return
        else:
            t["near"] = 0
        if off <= OFF_ROUTE_M:
            t["off"] = 0
            t["s"] = max(s, t["s"] - 500)
            t["log"] = (t["log"] + [[t["pos"]["ts"], self.model(t["s"])]])[-400:]
        else:
            t["off"] += 1
        stop = self.next_stop()
        if stop and t["status"] == "drive" and t["s"] > stop["s"] + 1500 and d_stop > 1500:
            t["leg"] += 1
            self.event("skip", f"An {stop['name']} vorbeigefahren")
        if dist(p, (t["dest"]["lat"], t["dest"]["lon"])) < 500 or self.end - t["s"] < 250 and off < 250:
            await self.stop("Angekommen", arrived=True)
            return
        if judge:
            await self._judge()

    def _arrive(self, stop, ts):
        t = self.t
        level = self.soc_now()
        t["s"] = stop["s"]
        t["status"] = "charge"
        t["charge"] = {"v": level, "ts": ts, "since": ts, "wait": 2.0, "kw": stop["kw"], "src": "gerechnet"}
        t["near"] = 0
        self.event("charge", f"Laden bei {stop['name']} mit rund {level:.0f} %")

    def _leave(self, ts):
        t = self.t
        level = round(self.soc_now(), 1)
        stop, m = self.next_stop(), self.model(t["s"])
        # Nur ein frischer echter Wert taugt als Ausgangspunkt für den Verbrauch der nächsten Etappe.
        real = t["charge"]["src"] != "gerechnet" and ts - t["charge"]["ts"] < 240
        t["status"], t["charge"], t["near"] = "drive", None, 0
        t["leg"] += 1
        t["soc"] = {"v": level, "ts": ts, "m": m, "src": "gerechnet"}
        t["anchor"] = {"v": level, "m": m} if real else None
        t["floor"] = None
        t["log"] = [[ts, m]]
        self.event("go", f"Weiter von {stop['name']} mit rund {level:.0f} %")

    # ---------- Entscheiden ----------

    async def _judge(self):
        t, now = self.t, self.clock()
        if not t:
            return
        notify = self.store.settings["notify"]
        stop = self.next_stop()
        if t["status"] == "charge":
            goal = self.target(t["leg"])
            if self.soc_now() >= goal and self._once(f"ready{t['leg']}"):
                await self.push("Weiterfahren", f"Rund {self.soc_now():.0f} % erreicht, das reicht mit Reserve.", tag="stop")
            return
        # Zweimal hintereinander neben der Strecke
        if t["off"] >= 2:
            await self._replan("Andere Strecke erkannt")
            return
        level = self.soc_now()
        goal_s = stop["s"] if stop else self.end
        left = level - self.pct(t["s"], goal_s)
        floor = self.store.settings["plan"]["min_stop_soc"] - 4 if stop else t["plan"]["arrival_target"] - 5
        floor = max(4, floor)
        if t["floor"] is not None:
            floor = min(floor, t["floor"] - 3)
        if left < floor:
            await self._replan("Verbrauch höher als geplant" if self.corr > 1.02 else "Akku reicht nicht bis zum nächsten Halt", low=left)
            return
        if not stop:
            return
        direct = level - self.pct(t["s"], self.end)
        beyond = t["plan"]["stops"][t["leg"] + 1]["s"] if t["leg"] + 1 < len(t["plan"]["stops"]) else None
        easy = direct >= t["plan"]["arrival_target"] + 2 or beyond and level - self.pct(t["s"], beyond) >= self.store.settings["plan"]["min_stop_soc"] + 2
        t["skip_hits"] = t["skip_hits"] + 1 if easy else 0
        if t["skip_hits"] >= 3 and self._once(f"skip{stop['id']}"):
            await self._replan("Ladestopp nicht nötig", quiet=False)
            return
        eta = (self.secs(stop["s"]) - self.secs(t["s"])) / 60
        if eta <= 25 and notify["precondition"] and stop["kw"] >= 100 and t["plan"]["weather"]["temp"] < 15 and self._once(f"warm{stop['id']}"):
            await self.push("Akku vorheizen", f"In {eta:.0f} min lädst du bei {stop['name']}. Jetzt im Auto unter Laden die Batteriekonditionierung starten.", tag="warm")
        if eta <= 25 and (self.providers.key or stop.get("src") == "open") and now - t["sent"].get("avail", 0) > 300:
            t["sent"]["avail"] = now
            got = await self.providers.availability(stop)
            if got:
                stop["avail"] = got
                broken = got.get("down", 0) >= got["total"]
                if got["free"] == 0 and self._once(f"{'down' if broken else 'full'}{stop['id']}"):
                    t["exclude"].append(stop["id"])
                    if not await self._replan(f"{stop['name']} ist {'gestört' if broken else 'belegt'}", max_extra=None if broken else 15):
                        t["exclude"].remove(stop["id"])

    def _once(self, key):
        if key in self.t["sent"]:
            return False
        self.t["sent"][key] = self.clock()
        return True

    async def replan(self, exclude=(), pin=()):
        """Von Hand ausgelöst."""
        async with self._lock:
            self.t["exclude"] = list(set(self.t["exclude"]) | set(exclude))
            self.t["last_plan"] = 0
            ok = await self._replan("Neu geplant", pin=pin, manual=True)
        self.save()
        return ok

    async def _replan(self, reason, low=None, pin=(), quiet=True, max_extra=None, manual=False):
        t, now = self.t, self.clock()
        if now - t["last_plan"] < COOLDOWN and not manual:
            return False
        t["last_plan"] = now
        p = t["pos"] or {"lat": self.track["pts"][0][0], "lon": self.track["pts"][0][1]}
        level = self.soc_now()
        old_next = self.next_stop()
        old_left = (self.secs(self.end) - self.secs(t["s"])) / 60 + sum(s["min"] + 5 for s in t["plan"]["stops"][t["leg"]:])
        try:
            plan = await self.planner.plan({"lat": p["lat"], "lon": p["lon"], "name": "Aktuelle Position"}, t["dest"], max(1.0, level),
                                           arrival_soc=t["plan"]["arrival_target"], exclude=t["exclude"], pin=pin,
                                           extra=t["factor"] / self.planner.factor(), now=now, only=t["plan"].get("only") or (), strategy=t["plan"].get("strategy"))
        except PlanError as e:
            t["off"] = 0
            if low is not None:
                t["floor"] = low
            if manual:
                raise
            if self._once("fail" + reason):
                self.event("warn", f"{reason}, aber kein neuer Plan: {e}")
                if low is not None:
                    await self.push("Akku wird knapp", f"{reason}. {e}.", tag="route")
            return False
        if max_extra is not None and plan["total_min"] > old_left + max_extra:
            return False
        new_next = plan["stops"][0] if plan["stops"] else None
        same = (old_next or {}).get("id") == (new_next or {}).get("id")
        t["km0"] += t["s"]
        t["m0"] = self.model(t["s"])
        t |= {"plan": plan, "leg": 0, "s": 0.0, "off": 0, "floor": plan["legs"][0]["soc1"] if low is not None and same else None, "skip_hits": 0, "status": "drive", "charge": None, "fix": [p["lat"], p["lon"]]}
        self.event("route", reason + ": " + self._describe(plan))
        if not same or not quiet or manual:
            if self.store.settings["notify"]["reroute"] and not manual:
                await self.push(reason, self._describe(plan), url=plan["gmaps"], tag="route")
                if self.store.settings["notify"]["auto_navigate"]:
                    await self.navigate(plan["gmaps"])
        return True

    @staticmethod
    def _describe(plan):
        if not plan["stops"]:
            return f"Ohne Laden bis zum Ziel, Ankunft mit {plan['arrival_soc']:.0f} %."
        s = plan["stops"][0]
        where = "" if s.get("land") == "NL" else s["addr"].split(",")[-1].strip()  # dort fehlt der Ort in der Adresse
        return f"Laden bei {s['name']}{' in ' + where if where else ''} bis {s['soc1']:.0f} %, rund {s['min']:.0f} min, {s['ct']:.0f} ct. Ankunft mit {plan['arrival_soc']:.0f} %."

    # ---------- Handy ----------

    def phone(self):
        return (self.car.phone() or {}).get("id")

    async def push(self, title, text, url=None, tag="ioniq", channel="Ioniq Route", path="/ioniq-app#route", icon="mdi:ev-station", actions=()):
        """url öffnet eine andere App, path eine Seite in Home Assistant. actions: weitere Knöpfe, sie melden sich als Ereignis zurück."""
        phone = self.phone()
        self.store.log("push", f"{title}: {text}")
        if not phone:
            return False
        data = {"tag": "ioniq-" + tag, "channel": channel, "importance": "high", "car_ui": self.store.settings["notify"]["car_ui"], "notification_icon": icon,
                "clickAction": url or path}
        buttons = ([{"action": "URI", "title": "Route öffnen", "uri": url}] if url else []) + [{"action": k, "title": name} for k, name in actions]
        if buttons:
            data["actions"] = buttons
        try:
            await self.bridge.notify(phone, title, text, data)
            return True
        except BridgeError as e:
            LOG.warning("Mitteilung: %s", e)
            return False

    async def command(self, message, data):
        if not self.phone():
            return
        try:
            await self.bridge.command(self.phone(), message, data)
        except BridgeError as e:
            LOG.warning("Befehl ans Handy: %s", e)

    async def navigate(self, url):
        await self.command("command_activity", {"intent_action": "android.intent.action.VIEW", "intent_uri": url,
                                                "intent_package_name": "com.google.android.apps.maps"})

    # ---------- Anzeige ----------

    def view(self):
        t = self.t
        if not t:
            return {"active": False, "last": self.store.get("last_trip")}
        now, stop, level = self.clock(), self.next_stop(), self.soc_now()
        stops = t["plan"]["stops"]
        charging = t["status"] == "charge"
        drive_left = (self.secs(self.end) - self.secs(t["s"])) / 60
        pending = stops[t["leg"]:]
        p = self.store.settings["plan"]
        veh = self.planner.vehicle()
        chill = energy.battery_factor(t["plan"]["weather"]["temp"], p["precondition"])
        load, lvl, pos, nxt = 0.0, level, t["s"], None
        for k, s in enumerate(pending):
            i = t["leg"] + k
            goal = self.target(i)
            if not (charging and k == 0):
                lvl -= self.pct(pos, s["s"])
            mins = energy.charge_minutes(veh, s["kw"], max(0, lvl), max(lvl, goal), chill)
            if k == 0:
                nxt = {"id": s["id"], "name": s["name"], "addr": s["addr"], "lat": s["lat"], "lon": s["lon"], "kw": s["kw"], "count": s["count"], "avail": s.get("avail"), "ct": s.get("ct"), "how": s.get("ct_label", ""),
                       "km": round((s["s"] - t["s"]) / 1000, 1), "min": round((self.secs(s["s"]) - self.secs(t["s"])) / 60), "soc": round(lvl), "goal": goal,
                       "charge_min": math.ceil(mins)}
            load += mins + (0 if charging and k == 0 else p["overhead_min"])
            lvl, pos = max(lvl, goal), s["s"]
        arrival = lvl - self.pct(pos, self.end)
        return {
            "active": True, "status": t["status"], "dest": t["dest"], "started": t["started"], "soc": round(level, 1), "soc_src": t["soc"]["src"],
            "soc_age": round((now - t["soc"]["ts"]) / 60), "next": nxt, "stops_left": len(pending), "arrival_soc": round(arrival), "eta": now + (drive_left + load) * 60,
            "km_left": round((self.end - t["s"]) / 1000, 1), "corr": round(t["factor"] / t["f0"], 2), "pos": t["pos"], "progress": round(t["s"] / max(1, self.end), 4),
            "off": t["off"] > 0, "events": t["events"][-8:][::-1], "gmaps": gmaps(pending[1:] if charging else pending, t["dest"]),
            "plan": {k: v for k, v in t["plan"].items() if k != "_track"}, "leg": t["leg"],
        }
