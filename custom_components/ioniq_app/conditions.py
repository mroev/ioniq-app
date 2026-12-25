"""Was unterwegs auf den Verbrauch wirkt: Höhe, Temperatur, Wind und Regen entlang einer Strecke."""

from bisect import bisect_left

from . import energy
from .geo import interp
from .providers import Weather, headwind

SMOOTH_M = 1300  # Das Geländemodell kennt keine Brücken und Einschnitte, deshalb zählt das Mittel über ein Stück Weg


class Conditions:
    """Werte je Meter ab Start. marks und skies: Wetter an einzelnen Stellen, climbs: Höhen in Metern."""

    def __init__(self, marks, skies, spots=(), heights=()):
        self.marks, self.skies = list(marks), list(skies)
        self.spots, self.heights = list(spots), smooth(spots, heights) if heights else []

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
    lo = 0
    for i in range(n):
        while spots[i] - spots[lo] > SMOOTH_M:
            lo += 1
        total = weight = 0.0
        k = lo
        while k < n and spots[k] - spots[i] <= SMOOTH_M:
            w = 1 - abs(spots[k] - spots[i]) / (SMOOTH_M * 1.05)
            total += w * heights[k]
            weight += w
            k += 1
        out.append(total / weight)
    return out


def profile(route, veh, around, where=None, extra=1.0):
    """Kumulierte kWh je Punkt der Strecke.

    around: Conditions oder ein Wetter für alles. where: rechnet Meter dieser Strecke in Meter der Strecke um, zu der around gehört."""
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
        out.append(out[-1] + extra * energy.segment_kwh(veh, cum[i + 1] - cum[i], v, sky.temp, hw, sky.rain, climb))
    # Kaltstart: Innenraum und Akku aufheizen
    warm = 0.35 * max(0.0, min(1.0, (15 - around.sky(0.0).temp) / 15)) * veh.factor
    return [e + warm * min(1.0, cum[i] / 4000) for i, e in enumerate(out)]


def anchored(pairs):
    """Umrechnung zwischen zwei Strecken mit gemeinsamen Punkten: [(Meter hier, Meter dort)], aufsteigend."""
    xs, ys = [p[0] for p in pairs], [p[1] for p in pairs]
    return lambda s: interp(xs, ys, s)
