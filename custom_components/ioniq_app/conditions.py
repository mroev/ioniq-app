"""Was unterwegs auf den Verbrauch wirkt: Höhe, Temperatur, Wind und Regen entlang einer Strecke."""

from bisect import bisect_left

from . import energy
from .geo import interp
from .meteo import Weather
from .providers import headwind

SMOOTH_M = 1300  # Das Geländemodell kennt keine Brücken und Einschnitte, deshalb zählt das Mittel über ein Stück Weg
START_M = 2500   # auf diesen ersten Metern fällt der Aufschlag fürs Losfahren an
COLD = ((0.0, 1.0),)


class Conditions:
    """Werte je Meter ab Start. marks und skies: Wetter an einzelnen Stellen, spots und heights: Höhen in Metern, None, wo keine bekannt ist."""

    def __init__(self, marks, skies, spots=(), heights=()):
        self.marks, self.skies = list(marks), list(skies)
        known = [(s, h) for s, h in zip(spots, heights) if h is not None]
        if len(known) < 3 or len(known) * 2 < len(spots):  # zu lückenhaft, dann lieber eben
            known = []
        self.spots = [s for s, _ in known]
        self.heights = smooth(self.spots, [h for _, h in known])

    @classmethod
    def flat(cls, weather):
        return weather if isinstance(weather, cls) else cls([0.0], [weather])

    def sky(self, s):
        """Wetter an der nächsten bekannten Stelle, die Temperatur dazwischen gemittelt."""
        m = self.marks
        if len(m) == 1:
            return self.skies[0]
        i = bisect_left(m, s)
        if i <= 0 or i >= len(m):
            return self.skies[min(max(i, 0), len(m) - 1)]
        part = (s - m[i - 1]) / ((m[i] - m[i - 1]) or 1)
        a, b = self.skies[i - 1], self.skies[i]
        near = a if part < 0.5 else b
        return Weather(a.temp + part * (b.temp - a.temp), near.wind, near.wind_from, near.rain, near.known)

    def height(self, s):
        return interp(self.spots, self.heights, s) if self.heights else 0.0

    @property
    def mean(self):
        """Ein Wetter für die ganze Fahrt: für die Anzeige und für die Akkutemperatur."""
        n = len(self.skies)
        return Weather(sum(w.temp for w in self.skies) / n, sum(w.wind for w in self.skies) / n, self.skies[n // 2].wind_from,
                       sum(w.rain for w in self.skies) * 2 >= n, all(w.known for w in self.skies))


def smooth(spots, heights):
    """Gleitendes Mittel mit abfallendem Gewicht, damit Ausreißer im Geländemodell keine Berge werden."""
    out, n = [], len(spots)
    wide = max(SMOOTH_M, 1.9 * (spots[-1] - spots[0]) / (n - 1)) if n > 1 else SMOOTH_M  # auf langen Strecken liegen die Punkte weiter auseinander
    lo = 0
    for i in range(n):
        while spots[i] - spots[lo] > wide:
            lo += 1
        total = weight = 0.0
        k = lo
        while k < n and spots[k] - spots[i] <= wide:
            w = 1 - abs(spots[k] - spots[i]) / (wide * 1.05)
            total += w * heights[k]
            weight += w
            k += 1
        out.append(total / weight)
    return out


def profile(route, veh, around, where=None, starts=COLD):
    """Kumulierte kWh je Punkt der Strecke.

    around: Conditions oder ein Wetter für alles. where: rechnet Meter dieser Strecke in Meter der Strecke um, zu der around gehört.
    starts: jedes Losfahren als (Meter, wie weit ausgekühlt). Am Anfang steht das Auto kalt da, wenn nichts anderes bekannt ist."""
    around = Conditions.flat(around)
    where = where or (lambda s: s)
    out, pts, cum = [0.0], route.points, route.cum
    hw, mark, sky = 0.0, -1.0, around.sky(0.0)
    level = around.height(where(0.0))
    hilly = bool(around.heights)
    for i, v in enumerate(route.kmh):
        # Wind und Temperatur je Kilometer reichen, sie ändern sich langsam
        if cum[i] - mark >= 1000 or mark < 0:
            j = i + 1
            while j < len(pts) - 1 and cum[j] - cum[i] < 1000:
                j += 1
            sky, mark = around.sky(where(cum[i])), cum[i]
            hw = headwind(sky, pts[i], pts[j])
        climb = 0.0
        if hilly:
            nxt = around.height(where(cum[i + 1]))
            climb, level = nxt - level, nxt
        out.append(out[-1] + energy.segment_kwh(veh, cum[i + 1] - cum[i], v, sky.temp, hw, sky.rain, climb))
    for begin, cold in starts:
        need = energy.start_kwh(around.sky(where(begin)).temp) * veh.start * cold
        if need > 0:
            out = [e + need * max(0.0, min(1.0, (s - begin) / START_M)) for s, e in zip(cum, out)]
    return out


def anchored(pairs):
    """Umrechnung zwischen zwei Strecken mit gemeinsamen Punkten: [(Meter hier, Meter dort)], aufsteigend."""
    xs, ys = [p[0] for p in pairs], [p[1] for p in pairs]
    return lambda s: interp(xs, ys, s)
