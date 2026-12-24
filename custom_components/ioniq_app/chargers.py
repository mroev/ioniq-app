"""Ladesäulen in der Nähe: Preis, Tempo, Belegung, Öffnung und was eine Ladung dort kostet."""

import asyncio
import logging
import time

from . import energy, hours, opendata, prices
from .bridge import BridgeError
from .geo import dist, interp
from .planner import PERCENT, QUIRKS, WEIGHT

LOG = logging.getLogger("ioniq.chargers")
EVERY_S = 1800         # Takt für die Sensoren, ohne Belegung
RADIUS_KM = 15
DETOUR = 1.3           # Straße statt Luftlinie


class Chargers:
    def __init__(self, store, providers, car, planner, bridge):
        self.store, self.providers, self.car, self.planner, self.bridge = store, providers, car, planner, bridge
        self.rows, self.ts, self.at = [], 0, None
        self._next = 0.0
        self._lock = asyncio.Lock()

    # ---------- Standort ----------

    def here(self):
        """Wo der Nutzer gerade ist: am Handy, sonst am Auto, sonst zu Hause."""
        now, spots = time.time(), []
        phone = self.car.phone()
        got = self.car.tracker(phone["tracker"]) if phone and phone["tracker"] else None
        if got and got[3] <= 3000:
            seen = max(got[2], self.car.reported(phone["tracker"]) or 0)
            spots.append({"lat": got[0], "lon": got[1], "src": "phone", "ts": seen, "acc": round(got[3])})
        c = self.car.state or {}
        if c.get("lat") is not None:
            spots.append({"lat": c["lat"], "lon": c["lon"], "src": "car", "ts": c.get("pos_ts") or 0, "acc": 30})
        fresh = [s for s in spots if now - s["ts"] < 1800]
        best = next(iter(fresh), None) or max(spots, key=lambda s: s["ts"], default=None)
        if best is None:
            home = self.car.zone_home()
            if home is None:
                return None
            best = {"lat": home["lat"], "lon": home["lon"], "src": "home", "ts": 0, "acc": 100}
        home = self.car.zone_home()
        return best | {"age_min": max(0, round((now - best["ts"]) / 60)) if best["ts"] else None,
                       "home": bool(home) and dist((best["lat"], best["lon"]), (home["lat"], home["lon"])) <= home["radius"] + 100}

    async def locate(self, wait=7.0):
        """Das Handy nach seinem Standort fragen. Die Browser-Ortung gibt es in der App von Home Assistant nicht."""
        phone, at = self.car.phone(), self.here()
        if not phone or not phone["tracker"] or at and at["src"] == "phone" and at["age_min"] is not None and at["age_min"] < 2:
            return at
        before = self.car.reported(phone["tracker"])
        try:
            await self.bridge.command(phone["id"], "request_location_update", {})
        except BridgeError as e:
            LOG.info("Standort: %s", e)
            return at
        end = time.monotonic() + wait
        while time.monotonic() < end:
            await asyncio.sleep(0.4)
            if self.car.reported(phone["tracker"]) != before:
                break
        return self.here()

    # ---------- Säulen ----------

    async def around(self, lat, lon, radius_km, soc=None, target=80, fresh=180, budget=8.0):
        """Säulen im Umkreis, fertig gerechnet. Rückgabe: (Liste, vollständig)."""
        found, complete = await self.providers.near(lat, lon, radius_km * 1000, fresh, budget)
        return self.rate(found, soc, target), complete

    def rate(self, found, soc=None, target=80):
        settings, now = self.store.settings, time.time()
        p, veh = settings["plan"], self.planner.vehicle()
        state = self.car.state or {}
        temp = state["temp"] if state.get("temp") is not None else 8.0
        soc = soc if soc is not None else state.get("soc") if state.get("soc") is not None else 40
        chill, per_km = energy.battery_factor(temp, p["precondition"]), energy.mixed_per100(veh, temp) / 100
        prefer, avoid = [x.lower() for x in p["prefer"] if x.strip()], [x.lower() for x in p["avoid"] if x.strip()]
        tables, out = {}, []
        for s in found:
            ac, land, low = bool(s.get("ac")), s.get("land") or "DE", (s["name"] + " " + s.get("title", "")).lower()
            km = s["m"] / 1000 * DETOUR
            drive = km / (35 if km < 8 else 55) * 60 + 1
            left = soc - km * per_km / veh.cap * 100
            key = (s["kw"], ac)
            if key not in tables:
                tables[key] = energy.charge_table(veh, s["kw"], 1.0 if ac else chill, ac)
            base, goal = tables[key], max(target, min(100, left + 1))
            mins = max(0.0, interp(PERCENT, base, goal) - interp(PERCENT, base, max(0, left)))
            kwh = max(0.0, goal - max(0, left)) / 100 * veh.cap / (energy.AC_LOSS if ac else energy.DC_LOSS)
            offer = prices.offer(settings, s["name"], s["kw"], now + drive * 60, s.get("tar") or (), land)
            times = s["times"] if s.get("times") else hours.from_osm(s.get("hours"))
            level = hours.during(s["name"], times, now + drive * 60, min(mins, 45), land)
            age = now - (s.get("st") or 0)
            if level[0] == hours.MAYBE and s.get("busy") and age < 900:
                level = hours.OPEN, "Laden hat zu, dort lädt aber gerade jemand"
            busy = opendata.avail(s) if s.get("src") == "open" and age < 1800 else None
            eur = prices.cost(offer, kwh, mins)
            # Meldet kein Punkt etwas anderes als eine Störung, taugt die Säule nicht als Tipp
            broken = bool(s.get("down")) and not s.get("free") and not s.get("busy") and age < 86_400
            score = 2 * drive + mins + WEIGHT["balanced"] * eur + (0 if level[0] == hours.OPEN else 25 if level[0] == hours.MAYBE else 200) + (200 if broken or left < 3 else 0)
            score += (15 if busy and not busy["free"] else 0) + next((v for k, v in QUIRKS.items() if k in low), 0.0) - (1.5 if any(x in low for x in prefer) else 0)
            out.append({
                "id": s["id"], "name": s["name"], "title": s.get("title", ""), "addr": s.get("addr", ""), "lat": s["lat"], "lon": s["lon"], "land": land, "ac": ac, "kw": s["kw"], "count": s["count"],
                "plugs": s.get("plugs") or [[s["kw"], s["count"]]], "ct": round(offer["ct"], 1), "lo": offer["lo"], "how": offer["how"], "kind": offer["kind"], "sure": offer["sure"],
                "fee": prices.fee_text(offer), "spot": offer["spot"], "each": round(prices.typical(offer), 1), "avail": busy, "broken": broken, "open": list(level), "km": round(km, 1), "drive": round(drive),
                "soc": round(left), "min": round(mins), "kwh": round(kwh, 1), "eur": round(eur, 2), "score": round(score, 1),
                "liked": any(x in low for x in prefer), "avoid": any(x in low for x in avoid),
                "note": "Kabel an älteren Säulen sind kurz, evtl. quer parken" if any(k in low for k in QUIRKS) else ""})
        return sorted(out, key=lambda r: r["score"])

    # ---------- Sensoren ----------

    async def tick(self, force=False):
        """Säulen im Umkreis für Dashboards und Automationen. Rückgabe: ob sich etwas geändert hat."""
        if self._lock.locked() or not force and time.monotonic() < self._next:
            return False
        async with self._lock:
            self._next = time.monotonic() + EVERY_S
            at = self.here()
            if at is None or self.providers.open is None:
                return False
            try:
                home = self.car.zone_home()
                if home:
                    await self.providers.open.prime(home["lat"], home["lon"])
                rows, _ = await self.around(at["lat"], at["lon"], RADIUS_KM, fresh=6 * 3600, budget=60)
            except Exception as e:  # noqa: BLE001 - die Sensoren dürfen fehlen, die App nicht
                LOG.warning("Ladesäulen im Umkreis: %s", e)
                self._next = time.monotonic() + 300
                return False
            self.rows = [r for r in rows if not r["ac"] and not r["avoid"]]
            self.ts, self.at = int(time.time()), at["src"]
            return True

    def usable(self):
        return [r for r in self.rows if r["open"][0] == hours.OPEN and r["sure"] and not r["broken"]]

    def cheapest(self):
        """Günstigster offener Schnelllader im Umkreis, bei gleichem Preis der nähere."""
        return min(self.usable(), key=lambda r: (round(r["each"]), r["km"]), default=None)

    def best(self):
        """Bester Mix aus Preis, Weg und Ladezeit."""
        return min(self.usable(), key=lambda r: r["score"], default=None)
