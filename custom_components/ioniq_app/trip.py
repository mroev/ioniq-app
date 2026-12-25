"""Überwachung der laufenden Fahrt: Akkustand mitrechnen, bei Abweichung neu planen, Mitteilungen schicken.

Der Akkustand vom Auto kommt nur alle paar Minuten oder gar nicht. Dazwischen rechnet die App mit dem
Verbrauchsprofil der Route und gleicht es mit jedem echten Wert ab.
"""

import asyncio
import json
import logging
import math
import re
import time
from bisect import bisect_left

from . import energy
from .geo import dist, interp, project
from .bridge import BridgeError
from .planner import BOTHER, WEIGHT, PlanError, gmaps, hm

LOG = logging.getLogger("ioniq.trip")
OFF_ROUTE_M = 900
COOLDOWN = 180
MAX_AGE = 14 * 3600
SLOW = 0.55  # ab hier lädt eine Säule auffällig langsamer als geplant
SILENT_KWH = 5.5  # so weit fährt die App ohne echten Akkustand, bevor sie nachfragt: rund 30 km
SOC_ACTION = "IONIQ_SOC"
TRAFFIC_S = 600    # so oft fragt die App, wie lange der Rest der Strecke gerade dauert
LATER_S = 600      # ab so viel Verspätung meldet sie sich
LOOK_S = 720       # so oft sucht sie nach einer besseren Säule
GAIN = 8.0         # so viele Minuten muss ein Wechsel bringen, Geld ist darin umgerechnet
SWAP_ACTION = "IONIQ_SWAP"
SENSE_KMH = 45     # schneller fährt kein Rennrad: So erkennt die App, dass eine geplante Fahrt mit dem Auto begonnen hat
SENSE_M = 5000     # so weit muss sie der Planung schon folgen, die ersten Kilometer sind für viele Ziele dieselben
SENSE_BEFORE, SENSE_AFTER = 45 * 60, 3 * 3600  # Losfahren vor und nach der geplanten Abfahrt
SENSE_SURE_M = 25_000  # biegt sie vorher ab, war es wohl eine andere Fahrt
QUIT_ACTION = "IONIQ_QUIT"


def clamp(x, lo, hi):
    return max(lo, min(hi, x))


class Trip:
    def __init__(self, store, planner, providers, car, bridge, clock=time.time):
        self.store, self.planner, self.providers, self.car, self.bridge, self.clock = store, planner, providers, car, bridge, clock
        self.t = store.get("trip")
        self._seen = None  # letzte Position, solange keine Fahrt läuft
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
        self.store.put("sensed", [*self.store.get("sensed", []), plan["id"]][-40:])  # dieselbe Planung beginnt nicht von selbst noch einmal
        self.t = {
            "plan": plan, "dest": plan["to"], "started": now, "status": "drive", "leg": 0, "s": 0.0, "pos": None,
            # m0: neutrale Modell-Energie bis zum Beginn des aktuellen Plans, log: [Zeit, Modell-Energie]
            "m0": 0.0, "log": [[now, 0.0]], "soc": {"v": plan["soc"], "ts": now, "m": 0.0, "src": "start"}, "anchor": {"v": plan["soc"], "m": 0.0},
            "f0": plan["factor"], "factor": plan["factor"], "acc": [0.0, 0.0], "total": [0.0, 0.0], "km0": 0.0,
            "seen": 0.0, "off": 0, "near": 0, "charge": None, "last_plan": now, "floor": None, "sent": {}, "events": [], "exclude": [], "skip_hits": 0,
            "fix": [plan["from"]["lat"], plan["from"]["lon"]], "halt": 0, "stay": None,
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
            mins = max(0.0, (self.clock() - c["ts"]) / 60 - c["wait"]) * c.get("pace", 1.0)
            chill = energy.battery_factor(t["plan"]["weather"]["temp"], self.store.settings["plan"]["precondition"])
            return min(100.0, energy.soc_after(veh, c["kw"], c["v"], mins, chill))
        if t["status"] == "stay":
            return clamp(t["soc"]["v"], 0, 100)
        return clamp(t["soc"]["v"] - (self.model(t["s"]) - t["soc"]["m"]) * t["factor"] / self.track["cap"] * 100, 0, 100)

    def next_stop(self):
        stops = self.t["plan"]["stops"]
        return stops[self.t["leg"]] if self.t["leg"] < len(stops) else None

    @property
    def halts(self):
        """Zwischenziele, die noch kommen. Das, an dem das Auto gerade steht, zählt nicht mehr dazu."""
        return self.t["plan"].get("halts", [])[self.t.get("halt", 0):]

    def next_halt(self):
        return next(iter(self.halts), None)

    def refill(self, after):
        """Der nächste Ort hinter Meter after, an dem der Akku voller wird: (Meter, gewünschter Akkustand bei der Ankunft)."""
        p = self.store.settings["plan"]
        spots = [s["s"] for s in self.t["plan"]["stops"][self.t["leg"]:]] + [h["s"] for h in self.halts if h.get("fill")]
        first = min((s for s in spots if s > after + 1), default=None)
        return (self.end, self.t["plan"]["arrival_target"]) if first is None else (first, p["min_stop_soc"])

    def target(self, i):
        """Ladeziel am Stopp i mit dem aktuellen Verbrauch."""
        stop = self.t["plan"]["stops"][i]
        goal, reserve = self.refill(stop["s"])
        need = self.pct(stop["s"], goal) + reserve
        return int(clamp(math.ceil(max(need, 0 if goal >= self.end else stop["soc1"])), 0, 100))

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

    async def answer(self, action, text):
        """Antwort auf die Frage nach dem Akkustand, direkt aus der Mitteilung."""
        found = re.search(r"\d+", str(text or "")) if action == SOC_ACTION and self.t else None
        if found and 1 <= int(found.group()) <= 100:
            await self.manual_soc(int(found.group()))
            return True
        return False

    async def tick(self):
        """Regelmäßig aufrufen: Handy- und Autoposition holen, Akkustand abgleichen, prüfen."""
        if not self.t:
            await self._sense()
            return
        now = self.clock()
        t = self.t
        stays = sum(h["stay"] for h in t["plan"].get("halts", [])) * 60
        parked = t["status"] == "stay" and now < t["stay"]["until"] + 12 * 3600
        if not parked and (now - t["started"] > MAX_AGE + stays or t["pos"] and now - t["pos"]["ts"] > 3 * 3600):
            await self.stop("Fahrt beendet, seit Stunden keine Position")
            return
        best, c = self._whereabouts(), self.car.state or {}
        async with self._lock:
            if best and best[0] > max(t["started"] - 60, (t["pos"] or {}).get("ts", 0)) and best[3] <= 400:
                t["pos"] = {"lat": best[1], "lon": best[2], "ts": best[0], "acc": best[3], "src": best[4]}
                await self._moved(judge=False)
            if self.t and c.get("soc") is not None and c.get("soc_ts") and c["soc_ts"] > t["soc"]["ts"] + 20:
                self._reading(c["soc"], c["soc_ts"], "Auto")
            if self.t:
                await self._judge()
        await self._traffic()
        await self._lookout()
        self.save()

    async def _traffic(self):
        """Verkehrslage auf dem Rest der Strecke. Daran hängen nur die Uhrzeiten, Umwege fährt Google Maps."""
        t, now = self.t, self.clock()
        if not t or t["status"] != "drive" or not t["pos"] or now - t["pos"]["ts"] > 300:
            return
        jam, left = t.get("jam") or {}, self.secs(self.end) - self.secs(t["s"])
        if left < 900 or now - jam.get("ts", t["started"]) < TRAFFIC_S:
            return
        t["jam"] = jam | {"ts": now}
        ahead = sorted([*t["plan"]["stops"][t["leg"]:], *self.halts], key=lambda x: x["s"])
        spots = [(x["lat"], x["lon"]) for x in (t["pos"], *ahead, t["dest"])]
        got = await self.providers.travel(spots, t["plan"].get("cruise") or 120, [now])
        if not got or not got[0] or self.t is not t:
            return
        before = jam.get("told") or self.view()["eta"]
        t["jam"] = {"ts": now, "pace": round(clamp(got[0][0] / left, 0.7, 4.0), 3), "told": before}
        eta = self.view()["eta"]
        if eta - before > LATER_S:
            t["jam"]["told"] = eta
            self.event("late", f"Verkehr: Ankunft {hm(eta)} statt {hm(before)} Uhr")
            if self.store.settings["notify"]["reroute"]:
                await self.push("Ankunft später", f"Der Verkehr kostet Zeit, du bist jetzt um {hm(eta)} statt {hm(before)} Uhr da.", tag="late")

    def _rest(self):
        """Wie die Fahrt ab hier geplant wird: (Start, Akkustand, Angaben)."""
        t, wish = self.t, self.t["plan"].get("wish") or {}
        p = t["pos"] or {"lat": self.track["pts"][0][0], "lon": self.track["pts"][0][1]}
        via = [{k: h[k] for k in ("lat", "lon", "name", "stay")} for h in self.halts if dist((p["lat"], p["lon"]), (h["lat"], h["lon"])) > 160]
        return {"lat": p["lat"], "lon": p["lon"], "name": "Aktuelle Position"}, max(1.0, self.soc_now()), {
            "via": via, "arrival_soc": t["plan"].get("arrival_asked", t["plan"]["arrival_target"]), "exclude": t["exclude"], "load": wish.get("load", ""), "cruise": wish.get("cruise"), "avoid": wish.get("avoid") or (), "pause": wish.get("pause") or (),
            "extra": t["factor"] / self.planner.factor(), "now": self.clock(), "only": t["plan"].get("only") or (), "strategy": t["plan"].get("strategy")}

    def _key(self, stop):
        """So heißt eine Säule in einem Plan, der hier beginnt: Hinter Zwischenzielen steht die Etappe dabei."""
        legs = sum(h["s"] < stop["s"] for h in self.halts)
        return f"{stop['id']}@{legs}" if legs else stop["id"]

    def _shown(self):
        """Was die Fahrt so, wie sie gerade angezeigt wird, noch kostet: (Minuten, Euro)."""
        seen, euro = self.view(), 0.0
        rows = [r for r in seen["ahead"] if r["kind"] == "stop"]
        for r, s in zip(rows, self.t["plan"]["stops"][self.t["leg"]:]):
            planned = max(1.0, s["soc1"] - s["soc0"])
            euro += max(0.0, s["cost"] + (max(0, r["goal"] - r["soc"]) - planned) * s["kwh"] / planned * (s.get("ct") or 0) / 100)
        return (seen["eta"] - self.clock()) / 60, euro

    async def _lookout(self):
        """Gibt es inzwischen eine bessere Strecke oder Säule? Die App schlägt sie vor, wechseln tut der Fahrer."""
        t, now = self.t, self.clock()
        stop = self.next_stop() if t else None
        if t and t.get("offer") and (not stop or now - t["offer"]["ts"] > 1200):
            t["offer"] = None
        if not stop or t["status"] != "drive" or t["off"] or not t["pos"] or t.get("offer") or now - t.get("looked", t["started"]) < LOOK_S or self.secs(stop["s"]) - self.secs(t["s"]) < 600:
            return
        t["looked"] = now
        here, level, rest = self._rest()
        try:
            new = await self.planner.plan(here, t["dest"], level, ways=True, **rest)
            first = new["stops"][0] if new["stops"] else None
        except PlanError as e:
            LOG.info("Bessere Säule: %s", e)
            return
        if self.t is not t or self.next_stop() is not stop or first and first["id"] == stop["id"] or f"offer{first and first['id']}" in t["sent"]:
            return
        # Verglichen wird mit dem, was der Fahrer gerade sieht, sonst stimmt das Versprechen nicht
        mins, euro = self._shown()
        took = new["total_min"] + (0 if new["source"]["route"] == "TomTom" else new["drive_min"] * (self.pace - 1))  # nur TomTom kennt den Verkehr schon
        quick, cheap, fewer = mins - took, euro - new["cost"], len(t["plan"]["stops"]) - t["leg"] - len(new["stops"])
        if quick + WEIGHT.get(new["strategy"], 3.5) * cheap + BOTHER * fewer < GAIN or quick < 4 and cheap < 1.5 or not self._once(f"offer{first and first['id']}"):
            return
        gain = " und ".join(x for x in (f"{quick:.0f} min schneller" if quick >= 3 else "", f"{cheap:.2f} € günstiger".replace(".", ",") if cheap >= 0.5 else "") if x)
        road = f" über {new['road']}" if new["kind"] == "other" and new["road"] else ""
        what = f"Laden bei {first['name']} statt {stop['name']}" if first else f"Ohne Laden statt über {stop['name']}"
        t["offer"] = {"ts": now, "key": first and first["key"], "name": first and first["name"], "old": stop["name"], "road": new["road"] if road else "", "min": round(quick), "eur": round(cheap, 2), "eta": now + took * 60, "soc": round(new["arrival_soc"]), "text": f"{what}{road}: {gain}"}
        self.event("offer", t["offer"]["text"])
        if self.store.settings["notify"]["reroute"]:
            await self.push("Bessere Route gefunden", f"{t['offer']['text']}. Ankunft {hm(t['offer']['eta'])} Uhr mit {new['arrival_soc']:.0f} %.", tag="offer", actions=[(SWAP_ACTION, "Übernehmen")])

    async def swap(self, yes=True, notify=False):
        """Antwort auf den Vorschlag. notify: Sie kam aus der Mitteilung, dann geht auch die neue Route wieder ans Handy."""
        offer = (self.t or {}).get("offer")
        if not offer:
            return False
        self.t["offer"] = None
        if yes:
            async with self._lock:
                self.t["last_plan"] = 0
                await self._replan("Gewechselt", pin=[offer["key"]] if offer["key"] else (), manual=True, ways=bool(offer.get("road")))
            if notify:
                if self.store.settings["notify"]["auto_navigate"]:
                    await self.navigate(self.link())
                await self.push("Neue Route", self._describe(self.t["plan"]), url=self.link(), tag="offer")
        self.save()
        return True

    # ---------- Fahrt von selbst erkennen ----------

    async def _sense(self):
        """Wer nach dem Planen einfach losfährt, soll trotzdem begleitet werden: Bewegt sich das Handy oder das Auto zügig auf einer geplanten Strecke, beginnt die Fahrt von selbst."""
        now, spot = self.clock(), self._whereabouts()
        if not self.store.settings["notify"]["sense"] or not spot or now - spot[0] > 300:
            return
        before, self._seen = self._seen, spot
        if not before or before[4] != spot[4]:
            return
        if before[0] == spot[0]:
            self._seen = before
            return
        gone, took = dist(before[1:3], spot[1:3]), spot[0] - before[0]
        if not 45 <= took <= 900 or gone < 900 or gone / took * 3.6 < SENSE_KMH:
            return
        used, opened = self.store.get("sensed", []), self.store.get("picked", "")
        # Zuerst der Vorschlag, den der Fahrer in Google Maps geöffnet hat, sonst die Empfehlung der neuesten Planung
        for row in self.store.rows("SELECT id, data FROM plans WHERE id NOT LIKE 'voll:%' ORDER BY id = ? DESC, ts DESC, rowid", (opened,)):
            plan = json.loads(row["data"])
            sure = plan["id"] == opened
            if plan["id"] in used or not -SENSE_BEFORE < now - plan["ts"] < SENSE_AFTER * (2 if sure else 1):
                continue
            tr = plan["_track"]
            (s0, off0, _), (s1, off1, _) = (project(p[1:3], tr["pts"], tr["cum"]) for p in (before, spot))
            if off0 > 250 or off1 > 250 or not 700 < s1 - s0 < 1.6 * gone + 500 or not (SENSE_M / 2 if sure else SENSE_M) < s1 < 0.6 * tr["cum"][-1]:
                continue
            await self.start(plan)
            self.t["auto"] = True
            c = self.car.state or {}
            if c.get("soc") is not None and c.get("soc_ts") and now - c["soc_ts"] < 2400:  # der echte Stand zählt, nicht der von der Planung
                self.t["soc"] = {"v": c["soc"], "ts": c["soc_ts"], "m": 0.0, "src": "Auto"}
                self.t["anchor"] = None
            await self.push(f"Fahrt nach {plan['to'].get('name', 'zum Ziel')}", f"Ich habe erkannt, dass du unterwegs bist, und melde mich bei Stau, knappem Akku oder einer besseren Route. {self._describe(plan)}", tag="sense", url=plan["gmaps"], actions=[(QUIT_ACTION, "Nicht begleiten")])
            return

    def _whereabouts(self):
        """Neueste Position von Handy oder Auto: (Zeit, lat, lon, Genauigkeit, Quelle)."""
        best, phone, c = None, self.car.phone(), self.car.state or {}
        got = self.car.tracker(phone["tracker"]) if phone and phone["tracker"] else None
        if got:
            best = (got[2], got[0], got[1], got[3], "Handy")
        if c.get("lat") is not None and c.get("pos_ts") and (best is None or c["pos_ts"] > best[0]):
            best = (c["pos_ts"], c["lat"], c["lon"], 30, "Auto")
        return best

    @property
    def pace(self):
        """Wievielmal so lange wie geplant der Rest gerade dauert."""
        jam = self.t.get("jam") or {}
        return jam.get("pace", 1.0) if self.clock() - jam.get("ts", 0) < 3 * TRAFFIC_S else 1.0

    def _reading(self, value, ts, src):
        """Echter Akkustand. Zwei echte Werte in derselben Etappe ergeben den Verbrauch dieser Fahrt."""
        t = self.t
        t["seen"] = self.model(t["s"])
        if t["status"] == "charge":
            self._charging(value, ts)
            t["charge"] |= {"v": value, "ts": ts, "wait": 0.0, "src": src}
            t["soc"] = {"v": value, "ts": ts, "m": self.model(t["s"]), "src": src}
            return
        if t["status"] == "stay":
            t["soc"] = {"v": value, "ts": ts, "m": self.model(t["s"]), "src": src}
            t["anchor"] = {"v": value, "m": self.model(t["s"])}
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

    def _charging(self, value, ts):
        """Zwei echte Werte an derselben Säule zeigen, wie schnell sie wirklich lädt."""
        c = self.t["charge"]
        c["log"] = (c.get("log") or []) + [[ts, value]]
        t0, v0 = c["log"][0]
        if value - v0 < 2 or ts - t0 < 150:
            return
        chill = energy.battery_factor(self.t["plan"]["weather"]["temp"], self.store.settings["plan"]["precondition"])
        planned = energy.charge_minutes(self.planner.vehicle(), c["kw"], v0, value, chill)
        c["pace"] = round(clamp(planned / ((ts - t0) / 60), 0.15, 1.3), 2)
        c["real_kw"] = round((value - v0) / 100 * self.track["cap"] / ((ts - t0) / 3600) / energy.DC_LOSS)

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
        halt = self.next_halt()
        if t["status"] == "stay":
            await self._parked(p, judge)
            return
        if halt and halt["stay"]:  # hinter das Zwischenziel geht es erst, wenn das Auto dort war. Der Rückweg führt oft über dieselbe Straße
            reach = min(reach, max(halt["s"] + 300, t["s"] + 1))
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
        elif stop and d_stop < 350 and not (halt and halt["s"] < stop["s"] - 500):
            t["near"] += 1
            if t["near"] >= 2:
                self._arrive(stop, t["pos"]["ts"])
                if judge:
                    await self._judge()
                return
        elif halt and dist(p, (halt["lat"], halt["lon"])) < 400 and not (stop and stop["s"] < halt["s"] - 500):
            t["near"] += 1
            if t["near"] >= 2 or not halt["stay"]:
                await self._stay(halt, t["pos"]["ts"])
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
        if halt and not halt["stay"] and t["s"] > halt["s"] + 300:
            t["halt"] = t.get("halt", 0) + 1
        if not self.halts and (dist(p, (t["dest"]["lat"], t["dest"]["lon"])) < 500 or self.end - t["s"] < 250 and off < 250):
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

    async def _stay(self, halt, ts):
        """Am Zwischenziel angekommen."""
        t = self.t
        level = round(self.soc_now(), 1)
        t["s"], t["near"], t["off"] = max(t["s"], halt["s"]), 0, 0
        t["halt"] = t.get("halt", 0) + 1
        if not halt["stay"]:
            return
        t["status"] = "stay"
        t["stay"] = {"since": ts, "until": ts + halt["stay"] * 60, "name": halt["name"], "lat": halt["lat"], "lon": halt["lon"], "fill": halt.get("fill"), "goal": round(halt["soc1"])}
        t["soc"] = {"v": level, "ts": ts, "m": self.model(t["s"]), "src": "gerechnet"} if t["soc"]["ts"] < ts else t["soc"]
        self.event("halt", f"{halt['name']} mit rund {level:.0f} % erreicht")
        x = halt.get("fill")
        if x:
            await self.push("Hier nebenbei laden", f"{x['name']}, {x['kw']:.0f} kW, {x['m']} m entfernt, {x['ct']:.0f} ct. Bis {halt['soc1']:.0f} % rund {x['min']:.0f} min.", url=gmaps([], x), tag="stop")

    async def _parked(self, p, judge):
        """Während des Aufenthalts. Das Handy geht spazieren, deshalb zählt nur das Auto oder eine Position deutlich weiter auf der Strecke."""
        t, tr = self.t, self.track
        away = dist(p, (t["stay"]["lat"], t["stay"]["lon"]))
        lo = max(0, bisect_left(tr["cum"], t["s"]) - 1)
        s, off, _ = project(p, tr["pts"], tr["cum"], lo, bisect_left(tr["cum"], t["s"] + 25_000) + 1)
        if t["pos"]["src"] == "Auto" and away > 900 or s > t["s"] + 2500 and off < 400 and away > 2500:
            self.go(t["pos"]["ts"])
            t["s"] = s if off <= OFF_ROUTE_M else t["s"]
        if judge:
            await self._judge()

    def go(self, ts=None):
        """Nach einem Aufenthalt geht es weiter."""
        t = self.t
        if t["status"] != "stay":
            return
        ts, m = ts or self.clock(), self.model(t["s"])
        real = t["soc"]["src"] != "gerechnet" and t["soc"]["ts"] > t["stay"]["since"]
        level = t["soc"]["v"]
        name = t["stay"]["name"]
        t |= {"status": "drive", "stay": None, "floor": None, "near": 0, "log": [[ts, m]], "soc": {"v": level, "ts": ts, "m": m, "src": t["soc"]["src"]}, "anchor": {"v": level, "m": m} if real else None}
        self.event("go", f"Weiter von {name} mit rund {level:.0f} %")

    # ---------- Entscheiden ----------

    async def _judge(self):
        t, now = self.t, self.clock()
        if not t:
            return
        notify = self.store.settings["notify"]
        stop = self.next_stop()
        if t["status"] == "charge":
            goal, c = self.target(t["leg"]), t["charge"]
            if self.soc_now() >= goal and self._once(f"ready{t['leg']}"):
                text = f"Rund {self.soc_now():.0f} % erreicht, das reicht mit Reserve." if c["src"] != "gerechnet" else f"Gerechnet ist genug drin. Fahr los, sobald das Auto {goal} % zeigt."
                await self.push("Weiterfahren", text, tag="stop")
            elif c.get("pace", 1.0) < SLOW and goal - self.soc_now() > 8 and self._once(f"slow{t['leg']}"):
                b = stop.get("plan_b")
                tip = f" Nächste Säule: {b['name']}, {str(b['km']).replace('.', ',')} km, {b['kw']:.0f} kW." if b else ""
                await self.push("Die Säule lädt langsam", f"Nur rund {c['real_kw']} kW, bis {goal} % dauert es noch etwa {self._left(goal):.0f} min.{tip}", url=gmaps([], b) if b else None, tag="stop")
            return
        if t["status"] == "stay":
            stay, x = t["stay"], t["stay"]["fill"]
            if x and t["soc"]["src"] != "gerechnet" and t["soc"]["v"] >= stay["goal"] and self._once(f"full{t['halt']}"):
                await self.push("Genug geladen", f"{t['soc']['v']:.0f} % reichen für die Weiterfahrt.", tag="stop")
            if stay["until"] - stay["since"] >= 1200 and now >= stay["until"] - 600 and self._once(f"go{t['halt']}"):
                await self.push("Gleich weiter", f"Von {stay['name']} nach {(self.next_halt() or t['dest']).get('name', 'Ziel')}. {self._describe_rest()}", url=self.link(), tag="stop")
            return
        # Zweimal hintereinander neben der Strecke
        if t["off"] >= 2:
            if t.get("auto") and t["km0"] + t["s"] < SENSE_SURE_M:
                await self.stop("Andere Fahrt erkannt")
                await self.command("clear_notification", {"tag": "ioniq-sense"})
                return
            await self._replan("Andere Strecke erkannt")
            return
        level = self.soc_now()
        goal_s, _ = self.refill(t["s"])
        left = level - self.pct(t["s"], goal_s)
        floor = self.store.settings["plan"]["min_stop_soc"] - 4 if goal_s < self.end else t["plan"]["arrival_target"] - 5
        floor = max(4, floor)
        if t["floor"] is not None:
            floor = min(floor, t["floor"] - 3)
        if self.model(t["s"]) - t.get("seen", 0.0) >= SILENT_KWH and left < floor + 14 and self._once(f"ask{t['leg']}/{t.get('halt', 0)}/{t['plan']['id']}"):
            await self.push("Stimmt der Akkustand?", f"Vom Auto kommt gerade nichts, gerechnet sind {level:.0f} %. Zeigt es etwas anderes, trag es ein. Beim Fahren macht das der Beifahrer.", tag="soc",
                            actions=[{"action": SOC_ACTION, "title": "Akku eintragen", "behavior": "textInput"}])
        if left < floor:
            await self._replan("Verbrauch höher als geplant" if self.corr > 1.02 else "Akku reicht nicht bis zum nächsten Halt", low=left)
            return
        if not stop:
            return
        beyond, reserve = self.refill(stop["s"])
        easy = level - self.pct(t["s"], beyond) >= reserve + 2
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
            stop = self.next_stop()
            pin = [self._key({"id": x, "s": stop["s"]}) for x in pin] if stop else pin
            ok = await self._replan("Neu geplant", pin=pin, manual=True)
        self.save()
        return ok

    def _left(self, goal):
        """Minuten bis zum Ladeziel, so schnell wie die Säule gerade lädt."""
        c = self.t["charge"]
        chill = energy.battery_factor(self.t["plan"]["weather"]["temp"], self.store.settings["plan"]["precondition"])
        return energy.charge_minutes(self.planner.vehicle(), c["kw"], self.soc_now(), goal, chill) / c.get("pace", 1.0)

    def _describe_rest(self):
        """Was auf dem nächsten Stück kommt."""
        halt, stops = self.next_halt(), self.t["plan"]["stops"][self.t["leg"]:]
        until = halt["s"] if halt else self.end
        here = [s for s in stops if s["s"] <= until]
        if here:
            return f"Unterwegs laden bei {here[0]['name']}, rund {here[0]['min']:.0f} min."
        return f"Der Akku reicht, Ankunft mit rund {max(0, self.soc_now() - self.pct(self.t['s'], until)):.0f} %."

    def link(self):
        """Google Maps bis zum nächsten Zwischenziel oder zum Ziel."""
        halt, stops = self.next_halt(), self.t["plan"]["stops"][self.t["leg"]:]
        stops = stops[1:] if self.t["status"] == "charge" else stops
        return gmaps([s for s in stops if not halt or s["s"] <= halt["s"]], halt or self.t["dest"], "highways" if "motorways" in (self.t["plan"].get("wish") or {}).get("avoid", ()) else "")

    async def skip_halt(self):
        """Das nächste Zwischenziel auslassen und neu planen."""
        async with self._lock:
            if self.t["status"] == "stay":
                self.go()
            elif self.halts:
                self.event("skip", f"{self.next_halt()['name']} ausgelassen")
                self.t["halt"] = self.t.get("halt", 0) + 1
                self.t["last_plan"] = 0
                await self._replan("Neu geplant", manual=True)
        self.save()

    async def _replan(self, reason, low=None, pin=(), quiet=True, max_extra=None, manual=False, ways=False):
        t, now = self.t, self.clock()
        if now - t["last_plan"] < COOLDOWN and not manual:
            return False
        t["last_plan"] = now
        here, level, rest = self._rest()
        old_next = self.next_stop()
        old_left = (self.secs(self.end) - self.secs(t["s"])) / 60 + sum(s["min"] + 5 for s in t["plan"]["stops"][t["leg"]:])
        try:
            plan = await self.planner.plan(here, t["dest"], level, pin=pin, ways=ways, **rest)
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
        t |= {"plan": plan, "leg": 0, "s": 0.0, "off": 0, "floor": plan["legs"][0]["soc1"] if low is not None and same else None, "skip_hits": 0, "status": "drive", "charge": None, "stay": None, "halt": 0, "offer": None, "fix": [here["lat"], here["lon"]],
              "jam": {"ts": now} if plan["source"]["route"] == "TomTom" else {k: v for k, v in (t.get("jam") or {}).items() if k != "told"}}  # TomTom rechnet den Stau schon mit ein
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
        buttons = ([{"action": "URI", "title": "Route öffnen", "uri": url}] if url else []) + [x if isinstance(x, dict) else {"action": x[0], "title": x[1]} for x in actions]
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
        now, level, plan = self.clock(), self.soc_now(), t["plan"]
        charging, staying = t["status"] == "charge", t["status"] == "stay"
        ride = lambda s: (self.secs(s) - self.secs(t["s"])) / 60 * self.pace  # Minuten Fahrt bis Meter s
        p = self.store.settings["plan"]
        veh = self.planner.vehicle()
        chill = energy.battery_factor(plan["weather"]["temp"], p["precondition"])
        # Was noch kommt, der Reihe nach: Ladestopps und Zwischenziele
        ahead = sorted([("stop", t["leg"] + k, s) for k, s in enumerate(plan["stops"][t["leg"]:])] + [("halt", None, h) for h in self.halts], key=lambda x: x[2]["s"])
        load, lvl, pos, rows = max(0.0, (t["stay"]["until"] - now) / 60) if staying else 0.0, level, t["s"], []
        for kind, i, s in ahead:
            here = charging and not rows
            if not here:
                lvl -= self.pct(pos, s["s"])
            row = {"kind": kind, "name": s["name"], "lat": s["lat"], "lon": s["lon"], "km": round((s["s"] - t["s"]) / 1000, 1), "min": round(ride(s["s"])), "soc": round(lvl), "eta": now + (ride(s["s"]) + load) * 60}
            if kind == "stop":
                goal = self.target(i)
                mins = energy.charge_minutes(veh, s["kw"], max(0, lvl), max(lvl, goal), chill) / (t["charge"].get("pace", 1.0) if here else 1.0)
                row |= {"id": s["id"], "addr": s["addr"], "kw": s["kw"], "count": s["count"], "avail": s.get("avail"), "ct": s.get("ct"), "how": s.get("ct_label", ""), "goal": goal, "charge_min": math.ceil(mins), "plan_b": s.get("plan_b")}
                load += mins + (0 if here else p["overhead_min"])
                lvl = max(lvl, goal)
            else:
                row |= {"stay": s["stay"], "fill": s.get("fill"), "goal": round(s["soc1"]) if s.get("fill") else None}
                load += s["stay"]
                lvl = max(lvl, s["soc1"]) if s.get("fill") else lvl
            rows.append(row)
            pos = s["s"]
        arrival = lvl - self.pct(pos, self.end)
        return {
            "active": True, "status": t["status"], "dest": t["dest"], "started": t["started"], "soc": round(level, 1), "soc_src": t["soc"]["src"],
            "soc_age": round((now - t["soc"]["ts"]) / 60), "next": rows[0] if rows else None, "ahead": rows, "stay": t["stay"] if staying else None, "stops_left": sum(r["kind"] == "stop" for r in rows), "arrival_soc": round(arrival), "eta": now + (ride(self.end) + load) * 60, "late": round(ride(self.end) * (1 - 1 / self.pace)),
            "km_left": round((self.end - t["s"]) / 1000, 1), "corr": round(t["factor"] / t["f0"], 2), "pos": t["pos"], "progress": round(t["s"] / max(1, self.end), 4), "s": round(t["s"]),
            "real_kw": (t["charge"] or {}).get("real_kw"), "offer": t.get("offer"), "off": t["off"] > 0, "events": t["events"][-8:][::-1], "gmaps": self.link(),
            "plan": {k: v for k, v in plan.items() if k != "_track"}, "leg": t["leg"],
        }
