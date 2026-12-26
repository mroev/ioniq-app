"""Wetter und Höhen von Open-Meteo.

Ohne Konto sind 600 Orte je Minute, 5.000 je Stunde und 10.000 am Tag frei, und jeder Ort einer Anfrage zählt einzeln. Ein Plan
mit drei Wegen fragte früher nach über tausend Höhen auf einmal, danach kam minutenlang gar nichts mehr, auch kein Wetter. Deshalb:

- Höhen ändern sich nie. Jede bleibt auf der Platte, und gefragt wird immer an denselben Stellen: wo die Straße ein festes Gitter
  kreuzt. Der nächste Plan auf dieser Straße braucht dann keine einzige mehr.
- Ein Wetterwert gilt für eine Zelle von rund 10 km und eine Stunde lang.
- Was über das Kontingent geht, holt die App in den nächsten Minuten nach. So lange gelten die Höhen links und rechts davon.
"""

import asyncio
import logging
import math
import time
from collections import OrderedDict, deque
from dataclasses import dataclass

from .net import ProviderError, read

LOG = logging.getLogger("ioniq.meteo")
FORECAST = "https://api.open-meteo.com/v1/forecast"
ELEVATION = "https://api.open-meteo.com/v1/elevation"
LIMIT = 500           # Orte je Minute, etwas unter dem, was erlaubt ist
SPARE = 60            # davon bleiben fürs Wetter frei
BRAKE_S = 70          # so lange fragt die App nicht mehr, wenn es doch zu viel war
FRESH_S = 3600
AHEAD_S = 15 * 86400  # so weit reicht die Vorhersage
LINES = 10, 16        # Gitter in tausendstel Grad: alle 1,1 km eine Linie
CELL = 0.1, 0.15      # Grad, eine Wetterzelle
FIELDS = "temperature_2m,wind_speed_10m,wind_direction_10m,precipitation"
SCHEMA = "CREATE TABLE IF NOT EXISTS ground(lat INTEGER, lon INTEGER, h REAL, PRIMARY KEY(lat, lon)) WITHOUT ROWID"


@dataclass
class Weather:
    temp: float = 10.0
    wind: float = 0.0
    wind_from: float = 0.0
    rain: bool = False
    known: bool = False


def raster(points, cum):
    """Wo die Strecke das Gitter kreuzt: [(Meter, Punkt)], dazu Start und Ziel. Auf langen Strecken zählt nur jede zweite oder vierte Linie."""
    wide = 1 if cum[-1] < 250_000 else 2 if cum[-1] < 600_000 else 4
    lines = [k * wide / 1000 for k in LINES]
    out = [(0.0, points[0])]
    for a, b, s0, s1 in zip(points, points[1:], cum, cum[1:]):
        hits = []
        for axis, step in enumerate(lines):
            lo, hi = sorted((a[axis], b[axis]))
            for k in range(math.floor(lo / step) + 1, math.floor(hi / step) + 1):
                part = (k * step - a[axis]) / (b[axis] - a[axis])
                hits.append((s0 + part * (s1 - s0), (a[0] + part * (b[0] - a[0]), a[1] + part * (b[1] - a[1]))))
        for hit in sorted(hits):
            if hit[0] - out[-1][0] > 150:
                out.append(hit)
    if cum[-1] - out[-1][0] > 150:
        out.append((cum[-1], points[-1]))
    return out


def parse_hours(data, start):
    """Stundenwerte je Ort als {Zeitstempel: (Temperatur, Wind, woher, Regen)}. start: Zeitstempel der ersten Stunde."""
    out = []
    for place in data if isinstance(data, list) else [data]:
        h = place["hourly"]
        rows = zip(h["temperature_2m"], h["wind_speed_10m"], h["wind_direction_10m"], h["precipitation"], strict=True)
        # Weiter in der Zukunft, als die Vorhersage reicht, steht nichts
        out.append({start + k * 3600: (float(t), float(w or 0), float(d or 0), float(p or 0)) for k, (t, w, d, p) in enumerate(rows) if t is not None})
    return out


class Meteo:
    def __init__(self, http, db=None, clock=time.time):
        self.http, self.db, self.clock = http, db, clock
        self.spent, self.brake, self.said = deque(), 0.0, 0.0  # (Zeit, Orte) der letzten Minute, Pause bis, zuletzt gemeldet
        self.ground = OrderedDict()   # Höhe je Punkt in tausendstel Grad
        self.flying = {}              # gerade unterwegs: Punkt -> Aufgabe
        self.later = OrderedDict()    # Punkte, für die das Kontingent nicht gereicht hat
        self.cells = OrderedDict()    # Wetter je Zelle: {Stunde: (geholt, Werte)}
        if db:
            db.execute(SCHEMA)

    # ---------- Kontingent ----------

    def room(self):
        """So viele Orte sind in dieser Minute noch frei."""
        now = self.clock()
        while self.spent and now - self.spent[0][0] >= 60:
            self.spent.popleft()
        return 0 if now < self.brake else LIMIT - sum(n for _, n in self.spent)

    def _take(self, n):
        self.spent.append((self.clock(), n))

    async def _ask(self, url, params, parse, wait=8):
        """Antwort oder None. Die Orte sind da schon vom Kontingent abgezogen."""
        try:
            return read(parse, await self.http.json("GET", url, timeout=wait, again=False, params=params))
        except ProviderError as e:
            if "429" in str(e):
                self.brake = self.clock() + BRAKE_S
            LOG.log(logging.WARNING if self.clock() - self.said > 1800 else logging.INFO, "Open-Meteo: %s", e)  # nicht jede Anfrage eines Plans einzeln
            self.said = self.clock()
            return None

    # ---------- Höhen ----------

    async def heights(self, points):
        """Höhe über dem Meer je Punkt, None, wo sie gerade nicht zu haben ist."""
        keys = [(round(a * 1000), round(b * 1000)) for a, b in points]
        missing = [k for k in dict.fromkeys(keys) if k not in self.flying and self._stored(k) is None]
        room = max(0, self.room() - SPARE)
        for k in missing[room:]:
            self.later[k] = True
        while len(self.later) > 5000:
            self.later.popitem(last=False)
        self._fetch(missing[:room])
        jobs = {self.flying[k] for k in keys if k in self.flying}
        if jobs:
            await asyncio.wait(jobs)
        out = [self.ground.get(k) for k in keys]
        while len(self.ground) > 30_000:
            self.ground.popitem(last=False)
        return out

    def _stored(self, key):
        if key not in self.ground and self.db:
            row = self.db.execute("SELECT h FROM ground WHERE lat=? AND lon=?", key).fetchone()
            if row:
                self.ground[key] = row[0]
        return self.ground.get(key)

    def _fetch(self, keys):
        """Fehlende Höhen in Stücken von hundert holen."""
        for i in range(0, len(keys), 100):
            part = keys[i:i + 100]
            self._take(len(part))
            task = asyncio.ensure_future(self._piece(part))
            self.flying |= dict.fromkeys(part, task)

    async def _piece(self, part):
        try:
            got = await self._ask(ELEVATION, {"latitude": ",".join(f"{a / 1000:.3f}" for a, _ in part), "longitude": ",".join(f"{b / 1000:.3f}" for _, b in part)},
                                  lambda d: {k: float(h) for k, h in zip(part, d["elevation"], strict=True)})
            if got is None:
                self.later |= dict.fromkeys(part, True)
                return
            self.ground |= got
            if self.db:
                self.db.executemany("INSERT OR REPLACE INTO ground VALUES(?,?,?)", [(*k, h) for k, h in got.items()])
        finally:
            for k in part:
                self.flying.pop(k, None)

    async def tick(self):
        """Nachholen, was beim letzten Plan nicht mehr ging, ohne dem nächsten etwas wegzunehmen."""
        if self.later and self.room() >= LIMIT * 0.6:
            part = [self.later.popitem(last=False)[0] for _ in range(min(100, len(self.later)))]
            self._fetch([k for k in part if k not in self.flying and self._stored(k) is None])
            if self.flying:
                await asyncio.wait(set(self.flying.values()))
        return False

    # ---------- Wetter ----------

    async def hours(self, points, times):
        """(Temperatur, Wind, woher, Regen) je Punkt zu seiner Zeit, None, wo nichts zu erfahren ist."""
        now = self.clock()
        cells = [(round(a / CELL[0]), round(b / CELL[1])) for a, b in points]
        slots = [round(t / 3600) * 3600 for t in times]

        def look(cell, hour):
            got = self.cells.get(cell, {}).get(hour)
            # Was war, bleibt. Was kommt, gilt eine Stunde lang
            return got[1] if got and (got[0] > hour + 1800 or now - got[0] < FRESH_S) else None

        # Weiter als zwei Wochen voraus gibt es keine Vorhersage, weiter als drei Monate zurück keine Stundenwerte
        ask = [(c, h) for c, h in zip(cells, slots) if look(c, h) is None and now - 90 * 86400 < h < now + AHEAD_S]
        missing = list(dict.fromkeys(c for c, _ in ask))
        if missing and self.room() >= len(missing):
            asked = [h for _, h in ask]
            first, last = min(asked), max(asked) + (3 * 3600 if max(asked) > now else 0)  # beim Umplanen ist das Auto etwas später dort
            hour = lambda t: time.strftime("%Y-%m-%dT%H:00", time.gmtime(t))
            params = {"latitude": ",".join(f"{i * CELL[0]:.2f}" for i, _ in missing), "longitude": ",".join(f"{j * CELL[1]:.2f}" for _, j in missing), "wind_speed_unit": "ms", "hourly": FIELDS,
                      "start_hour": hour(first), "end_hour": hour(last)}
            got = None
            for wait in (5, 7):  # manchmal hängt eine einzelne Anfrage, die nächste geht durch
                if got is None and self.room() >= len(missing):
                    self._take(len(missing))
                    got = await self._ask(FORECAST, params, lambda d: dict(zip(missing, parse_hours(d, first), strict=True)), wait)
            for cell, rows in (got or {}).items():
                self.cells[cell] = self.cells.pop(cell, {}) | {h: (now, v) for h, v in rows.items()}
            while len(self.cells) > 400:
                self.cells.popitem(last=False)
        return [look(c, h) for c, h in zip(cells, slots)]

