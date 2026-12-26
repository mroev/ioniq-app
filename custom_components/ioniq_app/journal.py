"""Fahrtenbuch: Fahrten aus Kilometerstand, Akku und Standort des Autos.

Das Auto meldet sich nur ab und zu. Eine Fahrt beginnt deshalb mit der letzten Meldung vor dem ersten neuen Kilometer
und endet mit der letzten Meldung, bei der noch Kilometer dazukamen.
"""

import datetime as dt
import logging
import time

from . import energy, prices
from .car import TZ
from .geo import dist

LOG = logging.getLogger("ioniq.journal")
PAUSE_S = 600        # so lange ohne neuen Kilometer, dann ist die Fahrt vorbei
QUIET_S = 1800       # und so lange, wenn sich das Auto gar nicht mehr meldet
ROLLING = 25         # km/h im Mittel zwischen zwei Meldungen: Das Auto stand dazwischen nicht lange
FIELDS = ("start", "end", "km", "soc0", "soc1", "kwh", "temp", "lat0", "lon0", "lat1", "lon1", "name0", "name1", "odo")


def day_start(now, back=0):
    d = dt.datetime.fromtimestamp(now, TZ).date() - dt.timedelta(days=back)
    return int(dt.datetime(d.year, d.month, d.day, tzinfo=TZ).timestamp())


def mend(store):
    """Bis 1.7 las die App eine Meldung vom Auto, bevor alle Werte da waren: Der neue Akkustand steht im Verlauf neben Kilometern und Ort der Meldung davor.
    Geht dadurch fast alles im Stand verloren und beim Fahren nichts, rücken sie eine Zeile zurück. Rückgabe: ob es so war."""
    rows = store.rows("SELECT * FROM readings ORDER BY ts")
    moved = [a | {k: b[k] for k in ("odo", "range", "charging", "plugged", "lat", "lon")} for a, b in zip(rows, rows[1:])] + rows[-1:]

    def standing(rows):
        return sum(a["soc"] - b["soc"] for a, b in zip(rows, rows[1:]) if a["soc"] > b["soc"] and a["odo"] is not None and b["odo"] is not None and b["odo"] - a["odo"] < 0.3)

    lost = sum(max(0.0, a["soc"] - b["soc"]) for a, b in zip(rows, rows[1:]))
    if lost < 3 or standing(rows) - standing(moved) < 0.3 * lost:
        return False
    for r in moved:
        store.run("UPDATE readings SET odo=?, range=?, charging=?, plugged=?, lat=?, lon=? WHERE ts=?", (r["odo"], r["range"], r["charging"], r["plugged"], r["lat"], r["lon"], r["ts"]))
    return True


class Journal:
    def __init__(self, store, car, bridge, providers, clock=time.time):
        self.store, self.car, self.bridge, self.providers, self.clock = store, car, bridge, providers, clock
        self._names = 0.0  # vorher keine neuen Ortsnamen holen
        car.journal = self
        known = store.get("journeys_v", 0)
        if known < 2:
            if mend(store) or not known:  # noch einmal aus dem Verlauf aufbauen, auch aus der Zeit vor dem Fahrtenbuch
                store.run("DELETE FROM journeys")
                store.drop("open_journey")
                rows = store.rows("SELECT * FROM readings ORDER BY ts")
                for last, now in zip(rows, rows[1:]):
                    self.feed(last, now, now["ts"])
            store.put("journeys_v", 2)

    def feed(self, last, s, ts):
        """Mit jeder neuen Meldung vom Auto: last und s sind zwei aufeinanderfolgende Stände."""
        open_ = self.store.get("open_journey")
        step = s["odo"] - last["odo"] if s["odo"] is not None and last["odo"] is not None else 0
        if 0.3 <= step < 1500:
            rolling = step / max(1, ts - last["ts"]) * 3600 >= ROLLING
            if open_ and ts - open_["end"] > PAUSE_S and not rolling:  # lange still und kaum weiter: dazwischen stand das Auto
                self.close(open_)
                open_ = None
            open_ = open_ or rolling and self._resume(last) or {"start": last["ts"], "soc0": last["soc"], "odo0": last["odo"], "lat0": last["lat"], "lon0": last["lon"]}
            open_ |= {"end": ts, "soc1": s["soc"], "odo1": s["odo"], "lat1": s["lat"], "lon1": s["lon"], "temp": s["temp"]}
        elif open_:
            if s["lat"] is not None:  # die Position kommt oft erst nach dem Abstellen
                open_["lat1"], open_["lon1"] = s["lat"], s["lon"]
            if ts - open_["end"] >= PAUSE_S or s["charging"]:
                self.close(open_)
                return
        if open_:
            self.store.put("open_journey", open_)

    def _resume(self, last):
        """Die letzte Fahrt geht weiter, das Auto hatte sich nur länger nicht gemeldet."""
        r = self.store.one("SELECT * FROM journeys ORDER BY end DESC LIMIT 1")
        if not r or r["end"] != last["ts"] or r["odo"] != last["odo"]:
            return None
        self.store.run("DELETE FROM journeys WHERE id=?", (r["id"],))
        return {"start": r["start"], "soc0": r["soc0"], "odo0": r["odo"] - r["km"], "lat0": r["lat0"], "lon0": r["lon0"]}

    def close(self, o):
        self.store.drop("open_journey")
        km = o["odo1"] - o["odo0"]
        used = o["soc0"] - o["soc1"]
        # Zwischen zwei Meldungen kann eine Nacht liegen. Früher als bei Stadttempo ist niemand losgefahren.
        start = max(o["start"], o["end"] - km / 35 * 3600 - 600)
        kwh = used / 100 * self.store.settings["car"]["usable_kwh"] if used >= 0 else None
        self.store.run(f"INSERT INTO journeys({','.join(FIELDS)}) VALUES({','.join('?' * len(FIELDS))})",
                       (int(start), int(o["end"]), km, o["soc0"], o["soc1"], kwh, o.get("temp"), o["lat0"], o["lon0"], o["lat1"], o["lon1"], None, None, o["odo1"]))

    async def tick(self):
        """Stille Fahrten abschließen und Orte benennen. Rückgabe: ob sich etwas geändert hat."""
        open_, changed = self.store.get("open_journey"), False
        if open_ and self.clock() - open_["end"] > QUIET_S:
            self.close(open_)
            changed = True
        if self.clock() < self._names:
            return changed
        for r in self.store.rows("SELECT * FROM journeys WHERE name0 IS NULL OR name1 IS NULL ORDER BY end DESC LIMIT 4"):
            names = [r["name0"] or await self._name(r["lat0"], r["lon0"]), r["name1"] or await self._name(r["lat1"], r["lon1"])]
            if names != [r["name0"], r["name1"]]:
                self.store.run("UPDATE journeys SET name0=?, name1=? WHERE id=?", (*names, r["id"]))
                changed = True
            if None in names:  # die Ortssuche antwortet gerade nicht
                self._names = self.clock() + 1800
        return changed

    async def _name(self, lat, lon):
        """Ort zu einer Position. None: gerade nicht zu erfahren."""
        if lat is None or lon is None:
            return "Unbekannt"
        name, _ = self.car.place(lat, lon)
        if name != "Unterwegs":
            return name
        zone = next((z for z in self.bridge.zones() if dist((lat, lon), (z["lat"], z["lon"])) <= max(150, z["radius"]) + 50), None)
        if zone:
            return zone["name"]
        got = await self.providers.reverse(lat, lon)
        return got if got is None else got or "Unterwegs"

    # ---------- Auswertung ----------

    def price(self):
        """ct je kWh im Akku: was die letzten Ladungen gekostet haben, sonst der Preis zu Hause."""
        rows = self.store.rows("SELECT kwh, kwh_in, ct FROM charges WHERE kwh > 0 AND ct IS NOT NULL ORDER BY start DESC LIMIT 12")
        kwh = sum(r["kwh"] for r in rows)
        if kwh >= 5:
            return sum(r["kwh_in"] * r["ct"] for r in rows) / kwh
        own = prices.own_price(self.store.settings, "Zuhause", dt.date.today().isoformat())
        return (own[0] if own else 30.0) / energy.AC_LOSS

    def km_since(self, ts):
        """Kilometer seit einem Zeitpunkt, direkt aus dem Kilometerstand."""
        now = self.store.one("SELECT odo FROM readings WHERE odo IS NOT NULL ORDER BY ts DESC LIMIT 1")
        then = (self.store.one("SELECT odo FROM readings WHERE odo IS NOT NULL AND ts < ? ORDER BY ts DESC LIMIT 1", (ts,))
                or self.store.one("SELECT odo FROM readings WHERE odo IS NOT NULL ORDER BY ts LIMIT 1"))
        return round(max(0.0, now["odo"] - then["odo"]), 1) if now and then else None

    def today(self):
        return self.km_since(day_start(self.clock()))

    def week(self):
        now = self.clock()
        return self.km_since(day_start(now, dt.datetime.fromtimestamp(now, TZ).weekday()))

    def month(self):
        now = self.clock()
        return self.km_since(day_start(now, dt.datetime.fromtimestamp(now, TZ).day - 1))

    def view(self, limit=200):
        ct, now = self.price(), self.clock()

        def total(rows):
            real = [r for r in rows if r["kwh"] is not None]
            km, kwh = sum(r["km"] for r in real), sum(r["kwh"] for r in real)
            return {"n": len(rows), "km": round(sum(r["km"] for r in rows), 1), "kwh": round(kwh, 1), "euro": round(kwh * ct / 100, 2),
                    "per100": round(kwh / km * 100, 1) if km >= 20 and kwh >= 2 else None}

        rows = self.store.rows("SELECT * FROM journeys ORDER BY end DESC")
        months = {}
        for r in rows:
            d = dt.datetime.fromtimestamp(r["end"], TZ)
            months.setdefault(f"{d.year}-{d.month:02d}", []).append(r)
        monday = day_start(now, dt.datetime.fromtimestamp(now, TZ).weekday())
        first = day_start(now, dt.datetime.fromtimestamp(now, TZ).day - 1)
        known = self.car.learner.factors()
        want = lambda r: self.car.learner.want(r, known) if r["kwh"] is not None else None  # so viel wäre zu erwarten gewesen
        out = [{"id": r["id"], "start": r["start"], "end": r["end"], "km": round(r["km"], 1), "soc0": r["soc0"], "soc1": r["soc1"], "from": r["name0"] or "", "to": r["name1"] or "",
                "euro": None if r["kwh"] is None else round(r["kwh"] * ct / 100, 2),
                "pct": None if r["kwh"] is None else round(r["soc0"] - r["soc1"], 1), "kwh": None if r["kwh"] is None else round(r["kwh"], 1), "want": want(r), "temp": r["temp"], "rest": r["rest"] if r["model"] else None,
                "per100": round(r["kwh"] / r["km"] * 100, 1) if r["kwh"] and r["km"] >= 5 and r["soc0"] - r["soc1"] >= 2 else None} for r in rows[:limit]]
        return {"rows": out, "running": bool(self.store.get("open_journey")), "week": total([r for r in rows if r["end"] >= monday]) | {"km": self.week() or 0},
                "month": total([r for r in rows if r["end"] >= first]) | {"km": self.month() or 0}, "all": total(rows), "ct": round(ct, 1),
                "months": [{"key": k} | total(v) for k, v in sorted(months.items())][-12:]}
