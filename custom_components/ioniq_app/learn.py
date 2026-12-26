"""Lernt aus jeder Fahrt, was der Ioniq wirklich braucht.

Strom geht auf drei Arten weg, und jede wächst mit etwas anderem: beim Fahren mit den Kilometern, beim Losfahren mit jedem
Start im kalten Auto und im Stand mit der Zeit. Wer alles auf die Kilometer rechnet, hält nach einer Woche Kurzstrecke die
Autobahn für doppelt so durstig, wie sie ist. Deshalb lernt die App zwei Werte getrennt:

fahren  Verbrauch je Kilometer gegenüber dem Modell in energy.py
start   Aufschlag je Losfahren gegenüber energy.start_kwh

Der Stand kommt aus dem Akkuverlauf dazu, aber nur für die Reichweite im Alltag. Jede Fahrt aus dem Fahrtenbuch zählt, auch
die erste: Sie wird auf der echten Strecke mit Höhe und Wetter von damals nachgerechnet und mit dem verglichen, was der Akku
verloren hat. Wie viel sie bewegt, richtet sich danach, wie genau sie ist. Der Akku meldet sich in halben Prozenten, auf
2 km ist das fast nichts wert, auf 50 km viel.
"""

import logging
import math
import time
from dataclasses import dataclass

from . import energy
from .conditions import Conditions, profile
from .geo import at, dist, interp
from .meteo import Weather, raster
from .net import ProviderError

LOG = logging.getLogger("ioniq.learn")
MODEL = 1              # hochzählen, wenn sich das Modell ändert: Dann rechnet die App die letzten Fahrten neu nach
MOST = 150             # so viele Fahrten gehen höchstens ein
HALF_KM = 2000         # nach so vielen Kilometern zählt eine Fahrt nur noch halb
SPREAD = 0.12, 0.5     # so weit liegen Fahren und Losfahren ohne jede Fahrt vermutlich neben dem Modell
DRIVE, START = (0.75, 1.5), (0.3, 3.0)
IDLE_KW = 0.01         # was zwischen der letzten Meldung und dem Losfahren verloren geht
SURE = 1.64            # 9 von 10 Fällen
FLOOR = 0.03           # genauer als 3 % wird es nie: Wind, Verkehr und Fahrweise ändern sich
DAYS, NEAR_KM, FULL_KM = 45, 400, 40  # Alltag: die letzten Wochen, höchstens so viele Kilometer, und eine lange Fahrt zählt wie eine von 40 km
AGE = 85 * 86400       # so weit zurück kennt der Wetterdienst die Stunden


@dataclass
class Sample:
    """Eine Fahrt: was sie gebraucht hat und was das Modell dazu sagt."""
    km: float
    kwh: float
    model: float       # Fahren laut Modell
    cold: float = 0.0  # Losfahren laut Modell
    idle: float = 0.0
    rel: float = 0.12  # so ungenau ist die nachgerechnete Strecke


@dataclass
class Learned:
    drive: float = 1.0
    start: float = 1.0
    cov: tuple = (SPREAD[0] ** 2, 0.0, SPREAD[1] ** 2)
    n: int = 0
    km: float = 0.0

    def error(self, model, cold):
        """So weit liegt die Vorhersage für eine Fahrt in 9 von 10 Fällen höchstens daneben, als Anteil."""
        a, ab, b = self.cov
        want = self.drive * model + self.start * cold
        return SURE * math.hypot(math.sqrt(max(0.0, a * model * model + 2 * ab * model * cold + b * cold * cold)) / max(0.1, want), FLOOR)


def fit(samples, step=0.205):
    """Fahren und Losfahren aus allen Fahrten, die jüngste zuerst. step: kWh je kleinstem Schritt der Akkuanzeige.

    Ausgleichsrechnung mit zwei Unbekannten. Anfangs hält das Modell dagegen, Ausreißer zählen weniger."""
    va, vb = SPREAD[0] ** 2, SPREAD[1] ** 2
    a = b = 1.0
    for turn in range(4):
        aa, ab, bb, ya, yb, run = 1 / va, 0.0, 1 / vb, 1 / va, 1 / vb, 0.0
        for x in samples:
            var = step * step / 6 + (x.rel * x.model) ** 2 + (0.35 * x.cold) ** 2
            y = x.kwh - x.idle
            off = abs(y - a * x.model - b * x.cold) / math.sqrt(var)
            w = 0.5 ** (run / HALF_KM) * (1.0 if not turn or off < 2 else 2 / off) / var
            run += x.km
            aa, ab, bb = aa + w * x.model * x.model, ab + w * x.model * x.cold, bb + w * x.cold * x.cold
            ya, yb = ya + w * x.model * y, yb + w * x.cold * y
        det = aa * bb - ab * ab
        a, b = (ya * bb - yb * ab) / det, (yb * aa - ya * ab) / det
    keep = lambda v, r: max(r[0], min(r[1], v))
    return Learned(keep(a, DRIVE), keep(b, START), (bb / det, -ab / det, aa / det), len(samples), sum(x.km for x in samples))


def rough(veh, km, temp):
    """Verbrauch einer Fahrt, von der nur die Länge bekannt ist: Je weiter, desto schneller war sie im Schnitt."""
    return energy.per100(veh, interp([2, 10, 25, 60, 150], [40, 50, 62, 82, 105], km), temp) * km / 100


class Learner:
    def __init__(self, store, providers, clock=time.time):
        self.store, self.providers, self.clock = store, providers, clock
        self._wait, self._tries, self._memo = 0.0, {}, {}

    def _same_car(self):
        """Anderes Modell oder anderes Auto in den Einstellungen: Alle Fahrten werden noch einmal nachgerechnet, bis dahin gelten die alten Werte."""
        sign = f"{MODEL}:" + ":".join(str(self.store.settings["car"][k]) for k in ("mass_kg", "cda", "heat_pump"))
        if self.store.get("learn_v") != sign:
            self.store.run("UPDATE journeys SET how=NULL")
            self.store.put("learn_v", sign)

    @property
    def cap(self):
        return self.store.settings["car"]["usable_kwh"]

    def vehicle(self, load=""):
        """Das Modell ohne alles Gelernte."""
        return energy.Vehicle.from_settings(self.store.settings["car"], load=load)

    def _load(self, row):
        """Was auf dieser Fahrt außen am Auto hing, wenn sie geplant war."""
        return next((load for a, b, load in self.store.get("loads", []) if a < row["end"] and b > row["start"]), "")

    def once(self, name, make):
        """Rechnet nur neu, wenn eine Meldung, eine Fahrt oder eine Einstellung dazugekommen ist."""
        one = self.store.one("SELECT (SELECT max(ts) FROM readings) AS r, (SELECT max(end) FROM journeys) AS e, (SELECT count(*) FROM journeys) AS n, (SELECT count(how) FROM journeys) AS h, (SELECT count(*) FROM drives) AS d")
        key = (*one.values(), self.cap, str(self.store.settings["car"]))
        if self._memo.get(name, (None,))[0] != key:
            self._memo[name] = key, make()
        return self._memo[name][1]

    # ---------- Fahrten nachrechnen ----------

    async def tick(self):
        """Eine Fahrt je Takt nachrechnen, die jüngste zuerst. Unterwegs nicht, dann braucht die Fahrt die Dienste."""
        now = self.clock()
        self._same_car()
        if now < self._wait or self.store.get("trip") or self.store.get("open_journey"):
            return False
        row = self.store.one("SELECT * FROM journeys WHERE how IS NULL AND kwh IS NOT NULL AND km >= 1 ORDER BY end DESC LIMIT 1")
        if not row or self._behind(row):
            return False
        got = await self.trace(row)
        if got is None:  # ein Dienst antwortet nicht, später noch einmal
            self._tries[row["id"]] = self._tries.get(row["id"], 0) + 1
            self._wait = now + 900
            return False
        self.store.run("UPDATE journeys SET model=?, temp=?, rest=?, gap=?, how=? WHERE id=?", (*got, row["id"]))
        return True

    def _behind(self, row):
        """Liegt diese Fahrt so weit zurück, dass sie nichts mehr bewegt?"""
        return self.store.one("SELECT count(*) AS n FROM journeys WHERE end > ? AND how IS NOT NULL", (row["end"],))["n"] >= MOST

    async def trace(self, row):
        """(Modell kWh, Temperatur, Stunden im Stand davor, Stunden seit der letzten Meldung, Art) oder None, wenn gerade kein Dienst antwortet."""
        last = self.store.one("SELECT max(end) AS ts FROM journeys WHERE end <= ? AND id != ?", (row["start"] + 60, row["id"]))["ts"]
        seen = self.store.one("SELECT max(ts) AS ts FROM readings WHERE ts <= ?", (row["start"],))["ts"]
        rest = 12.0 if last is None else max(0.0, (row["start"] - last) / 3600)
        gap = 0.0 if seen is None else max(0.0, (row["start"] - seen) / 3600)
        final, veh = self._tries.get(row["id"], 0) >= 3, self.vehicle(self._load(row))
        way, route = self._way(row), None
        if len(way) > 2 or len(way) == 2 and dist(*way) > 400:
            try:
                route = await self.providers.route(way, self.store.settings["plan"]["cruise_kmh"], depart=self._again(row["start"]))
            except ProviderError as e:
                LOG.info("Fahrt nachrechnen: %s", e)
                if not final:
                    return None
        # Passt die Strecke nicht zum Kilometerstand, war es ein anderer Weg
        ratio = row["km"] * 1000 / route.metres if route and route.metres > 300 else 0
        if not 0.8 < ratio < 1.25:
            route = None
        temp, skies, marks = row["temp"], [], [0.0]
        if route:
            n = max(1, min(4, round(route.metres / 25_000)))
            marks = [route.metres * (k + 0.5) / n for k in range(n)]
        spots = [at(route.points, route.cum, m) for m in marks] if route else [w for w in way[:1] if w[0] is not None]
        if spots and self.clock() - row["start"] < AGE:
            span = row["end"] - row["start"]
            skies = await self.providers.skies(spots, [row["start"] + span * (m / route.metres if route else 0.5) for m in marks])
            if not all(s.known for s in skies):
                if not final:
                    return None
                skies = []
        if skies:
            temp = sum(s.temp for s in skies) / len(skies)
        temp = 10.0 if temp is None else temp
        if not route:
            return round(rough(veh, row["km"], temp), 3), round(temp, 1), round(rest, 2), round(gap, 2), "rough"
        grid = raster(route.points, route.cum)
        around = Conditions(marks, skies or [Weather(temp)] * len(marks), [s for s, _ in grid], await self.providers.heights([p for _, p in grid]))
        return round(profile(route, veh, around, starts=())[-1] * ratio, 3), round(temp, 1), round(rest, 2), round(gap, 2), f"{ratio:.3f}"

    def _way(self, row):
        """Wo die Fahrt entlangging: Start, die gemeldeten Orte dazwischen, Ziel."""
        ends = (row["lat0"], row["lon0"]), (row["lat1"], row["lon1"])
        if None in ends[0] or None in ends[1]:
            return [e for e in ends if None not in e][:1]
        way = [ends[0]]
        for r in self.store.rows("SELECT lat, lon FROM readings WHERE ts > ? AND ts < ? AND lat IS NOT NULL ORDER BY ts", (row["start"], row["end"])):
            spot = r["lat"], r["lon"]
            if len(way) < 9 and dist(spot, ends[1]) > 1500 and all(dist(spot, w) > 1500 for w in way):
                way.append(spot)
        return [*way, ends[1]]

    def _again(self, start):
        """Derselbe Wochentag, dieselbe Uhrzeit, aber in der Zukunft: Nur dafür kennt TomTom den üblichen Verkehr."""
        week = 7 * 86400
        return start + week * math.ceil((self.clock() + 1800 - start) / week)

    # ---------- Gelernt ----------

    def samples(self):
        """Alle brauchbaren Fahrten, die jüngste zuerst."""
        out, cap = [], self.cap
        rows = self.store.rows("SELECT * FROM journeys WHERE model > 0 AND kwh IS NOT NULL ORDER BY end DESC LIMIT ?", (MOST,))
        for r in rows:
            kwh = (r["soc0"] - r["soc1"]) / 100 * cap
            if kwh <= 4 * r["model"] + 3:  # mehr verliert kein Auto auf der Strecke: Da hat der Akkustand gesprungen
                rel = 0.22 if r["how"] == "rough" else 0.10 + 0.4 * abs(math.log(float(r["how"] or 1)))
                out.append((r["end"], Sample(r["km"], kwh, r["model"], energy.start_kwh(r["temp"]) * energy.cooled(r["rest"]), IDLE_KW * min(48.0, r["gap"]), rel)))
        # Begleitete Fahrten, von denen das Fahrtenbuch nichts weiß, etwa wenn nur Android Auto den Akkustand liefert
        for d in self.store.rows("SELECT * FROM drives WHERE model > 0 ORDER BY end DESC LIMIT 60"):
            if not self.store.one("SELECT 1 FROM journeys WHERE start < ? AND end > ? LIMIT 1", (d["end"] - 60, d["start"] + 60)):
                out.append((d["end"], Sample(d["km"], d["kwh"], d["model"], rel=0.10)))
        return [x for _, x in sorted(out, key=lambda t: -t[0])][:MOST]

    def _step(self):
        """Kleinster Schritt der Akkuanzeige in kWh: halbe oder ganze Prozent."""
        rows = self.store.rows("SELECT soc FROM readings ORDER BY ts DESC LIMIT 60")
        whole = len(rows) >= 12 and all(float(r["soc"]).is_integer() for r in rows)
        return self.cap / 100 * (1.0 if whole else 0.5)

    def learned(self):
        return self.once("learned", lambda: fit(self.samples(), self._step()))

    def factors(self):
        """(Fahren, Losfahren), wie sie gelten: gelernt oder von Hand."""
        c = self.store.settings["consumption"]
        if c["mode"] == "manual":
            return float(c["manual_factor"]), 1.0
        got = self.learned()
        return got.drive, got.start

    # ---------- Alltag ----------

    def _habits(self):
        """Wie der eigene Alltag aussieht: Straßen, Länge der Fahrten, wie kalt das Auto dabei ist und was im Stand verloren geht."""
        veh, since = self.vehicle(), int(self.clock()) - DAYS * 86400
        rows, near = [], 0.0
        for r in self.store.rows("SELECT * FROM journeys WHERE end > ? AND km >= 1 ORDER BY end DESC", (since,)):
            rows.append(r)
            near += min(r["km"], FULL_KM)
            if near >= NEAR_KM:
                break
        done = [r for r in rows if r["model"]]
        # Vorgaben für den Anfang: drei Fahrten von 12 km auf gemischten Straßen
        real = mix = 4.0
        for r in done:
            w = min(1.0, FULL_KM / r["km"])
            real, mix = real + w * r["model"], mix + w * energy.mixed_per100(veh, r["temp"]) * r["km"] / 100
        cold = (sum(energy.cooled(r["rest"]) for r in done) + 3 * 0.8) / (len(done) + 3)
        length = (near + 36) / (len(rows) + 3)
        lost = hours = driven = 0.0
        last = None
        for r in self.store.rows("SELECT ts, soc, odo, charging FROM readings WHERE ts > ? AND soc IS NOT NULL ORDER BY ts", (since,)):
            if last:
                step = max(0.0, r["odo"] - last["odo"]) if r["odo"] is not None and last["odo"] is not None else 0.0
                driven += step
                if step < 0.3 and not r["charging"] and not last["charging"] and r["soc"] <= last["soc"]:
                    lost, hours = lost + last["soc"] - r["soc"], hours + (r["ts"] - last["ts"]) / 3600
            last = r | {"odo": last["odo"]} if last and r["odo"] is None else r
        lost = lost / 100 * self.cap
        # Dazu drei Tage mit 0,3 kWh und 35 km, damit der erste Tag nicht alles bestimmt
        return {"road": real / mix, "cold": cold, "length": length, "stand": (lost + 0.9) / (driven + 105) * 100, "day": lost / hours * 24 if hours >= 24 else None,
                "trips": len(rows), "km": sum(r["km"] for r in rows)}

    def everyday(self, temp):
        """Verbrauch im Alltag auf 100 km bei dieser Temperatur, aufgeteilt in Fahren, Losfahren und Stand."""
        habits, (drive, start) = self.once("habits", self._habits), self.factors()
        road = drive * habits["road"] * energy.mixed_per100(self.vehicle(), temp)
        off = start * energy.start_kwh(temp) * habits["cold"] * 100 / habits["length"]
        return habits | {"drive": road, "start": off, "each": off * habits["length"] / 100, "per100": road + off + habits["stand"]}

    def motorway(self, temp, kmh):
        """(kWh auf 100 km, kWh fürs Losfahren) bei Reisetempo."""
        drive, start = self.factors()
        return drive * energy.per100(self.vehicle(), kmh, temp), start * energy.start_kwh(temp)

    # ---------- Anzeige ----------

    def view(self, temp, kmh):
        """Alles für die Seite „Verbrauch“."""
        got, daily, (way, off) = self.learned(), self.everyday(temp), self.motorway(temp, kmh)
        veh, (drive, start) = self.vehicle(), self.factors()
        rows = self.store.rows("SELECT * FROM journeys WHERE kwh IS NOT NULL AND km >= 1 ORDER BY end DESC LIMIT 60")
        points = [{"id": r["id"], "ts": r["end"], "km": round(r["km"], 1), "kwh": round((r["soc0"] - r["soc1"]) / 100 * self.cap, 2), "want": self.want(r, (drive, start))} for r in rows]
        waiting = self.store.one("SELECT count(*) AS n FROM journeys WHERE how IS NULL AND kwh IS NOT NULL AND km >= 1")["n"]
        model = energy.per100(veh, kmh, temp)
        return {"mode": self.store.settings["consumption"]["mode"], "drive": round(drive, 3), "start": round(start, 2), "trips": got.n, "km": round(got.km), "waiting": waiting if got.n < MOST else 0,
                "error": round(got.error(model, energy.start_kwh(temp)) * 100), "temp": round(temp, 1), "kmh": round(kmh), "per100": round(way, 1), "off": round(off, 2),
                "daily": {k: round(daily[k], 1) for k in ("per100", "drive", "start", "stand", "length")} | {"each": round(daily["each"], 2), "trips": daily["trips"], "km": round(daily["km"]), "day": None if daily["day"] is None else round(daily["day"], 2)},
                "points": points}

    def want(self, row, factors=None):
        """Was für diese Fahrt zu erwarten war, in kWh. None: noch nicht nachgerechnet."""
        if not row["model"]:
            return None
        drive, start = factors or self.factors()
        return round(drive * row["model"] + start * energy.start_kwh(row["temp"]) * energy.cooled(row["rest"]) + IDLE_KW * min(48.0, row["gap"]), 2)
