"""Sammelt nebenbei, wie voll die Säulen sind, damit die Vorhersage auf den eigenen Strecken schnell etwas taugt."""

import datetime as dt
import json
import random
import time
from collections import OrderedDict

from . import hours, opendata
from .geo import cumulative, decode, dist

HOURS = range(6, 23)   # nachts ist überall Platz
TILES = 28             # Kacheln je Stunde, damit der freie Dienst nicht überlastet wird


class Watch:
    """Schaut stündlich nach, wie voll die Säulen zu Hause und auf den zuletzt geplanten Strecken sind."""

    def __init__(self, store, open_, car, busy=lambda: False, clock=time.time):
        self.store, self.open, self.car, self.busy, self.clock = store, open_, car, busy, clock
        self.done = None
        self.minute = random.randint(5, 50)  # nicht jede Installation zur selben Minute

    def wanted(self):
        """Kacheln, in denen Schnelllader stehen oder die noch niemand kennt: erst zu Hause, dann entlang der letzten Pläne."""
        out, seen = OrderedDict(), []
        home = self.car.zone_home()
        if home:
            out.update(dict.fromkeys(sorted(opendata.around(home["lat"], home["lon"], 12_000))))
        for row in self.store.rows("SELECT data FROM plans WHERE id LIKE 'voll:%' ORDER BY ts DESC, rowid DESC"):
            line = decode(json.loads(row["data"])["line"])
            ends = line[0], line[-1]
            if any(dist(a, c) < 5000 and dist(b, d) < 5000 or dist(a, d) < 5000 and dist(b, c) < 5000 for a, b in seen for c, d in [ends]):
                continue
            seen.append(ends)
            out.update(dict.fromkeys(opendata.corridor(line, cumulative(line), 3000)))
        return [t for t in out if self.open.fast_in(t)]

    async def tick(self):
        now = dt.datetime.fromtimestamp(self.clock(), hours.TZ)
        if now.hour not in HOURS or now.minute < self.minute or (now.date(), now.hour) == self.done or self.busy():
            return None
        self.done = now.date(), now.hour
        tiles = self.wanted()
        if len(tiles) > TILES:  # jede Stunde ein anderes Stück, dann kommt mit der Zeit alles dran
            begin = (now.toordinal() * 24 + now.hour) * TILES % len(tiles)
            tiles = (tiles + tiles)[begin:begin + TILES]
        await self.open.tiles(tiles, fresh=1500, budget=90)
        return None
