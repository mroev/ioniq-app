"""Laderoutenplaner.

1. Direkte Route holen, Energie je Segment rechnen (Tempo, Temperatur, Wind, persönlicher Verbrauch).
2. Reicht der Akku bis zum Ziel mit der gewünschten Reserve, ist nichts zu tun.
3. Sonst alle Säulen entlang der Route holen, je Säule Preis und Öffnung zur Ankunftszeit bestimmen und je Abschnitt die
   besten behalten: nach Preis, nach Zeit, nach beidem und die Lieblingsbetreiber.
4. Per dynamischer Programmierung über (Säule, Akkustand) die Stopps mit dem kleinsten Aufwand suchen: Fahrzeit, Umweg,
   Ladezeit nach Ladekurve, Kosten. Das läuft mit verschiedenen Gewichten, daraus werden die Varianten.
5. Die Route über die gewählten Säulen neu holen und jede Etappe mit den echten Werten nachrechnen.
   Reicht eine Etappe nicht, mit Aufschlag wiederholen.

Passt mit den gewählten Filtern nichts, werden sie Stufe für Stufe gelockert, und der Plan sagt, was sich geändert hat.
"""

import asyncio
import math
import re
import secrets
import time
from bisect import bisect_left
from collections import OrderedDict
from dataclasses import dataclass, field
from urllib.parse import urlencode

from . import energy, hours, opendata, prices
from .geo import at, bearing, dist, encode, interp, project, simplify
from .providers import ProviderError, Weather, headwind

WEIGHT = {"fast": 0.4, "balanced": 3.5, "cheap": 12.0}  # Minuten, die ein Euro wert ist
MAX_NODES = 72
CORRIDOR_M = 4000
WIDE_M = 12_000  # letzter Versuch, wenn direkt an der Strecke nichts passt
SLOW_KW = 45
BOTHER = 3.0    # Minuten, die ein weiterer Stopp gefühlt kostet, über die reine Zeit hinaus
FULLER = 0.3    # Minuten je Prozentpunkt über der gewünschten Obergrenze
PATIENCE_S = 2.5  # so lange wartet ein fertiger Plan auf die Belegung der gewählten Säulen
SHORTEST = 10   # Prozentpunkte, für weniger lohnt sich kein Halt
PERCENT = list(range(101))
# Rastanlagen kennen nur eine Fahrtrichtung. Liegt eine links der Autobahn, gehört sie zur Gegenrichtung
REST = re.compile(r"rastst(?:ä|ae)tte|rastanlage|rastplatz|\bPWC\b|\bBAB ?\d|verzorgingsplaats", re.I)
WRONG_SIDE = 3.0  # Minuten Vorbehalt für andere Säulen dicht links der Autobahn, bis die echte Strecke es klärt
QUIRKS = {"tesla": 4.0}  # Minuten extra: Die Kabel der älteren Säulen reichen nicht bis zum Anschluss vorne rechts, man parkt quer


class PlanError(Exception):
    """Meldung für den Nutzer."""


def profile(route, veh, weather, extra=1.0):
    """Kumulierte kWh je Punkt."""
    out = [0.0]
    pts = route.points
    # Wind je Kilometer reicht, die Richtung ändert sich langsam.
    hw, mark = 0.0, -1.0
    for i, v in enumerate(route.kmh):
        if route.cum[i] - mark >= 1000 or mark < 0:
            j = i + 1
            while j < len(pts) - 1 and route.cum[j] - route.cum[i] < 1000:
                j += 1
            hw, mark = headwind(weather, pts[i], pts[j]), route.cum[i]
        out.append(out[-1] + extra * energy.segment_kwh(veh, route.cum[i + 1] - route.cum[i], v, weather.temp, hw, weather.rain))
    # Kaltstart: Innenraum und Akku aufheizen.
    warm = 0.35 * max(0.0, min(1.0, (15 - weather.temp) / 15)) * veh.factor
    return [e + warm * min(1.0, route.cum[i] / 4000) for i, e in enumerate(out)]


def along(stations, route, max_off, pin=()):
    """Säulen auf die Strecke legen: Meter ab Start, Abstand, Umweg."""
    line = simplify(route.points, 25)
    cum = [0.0]
    for a, b in zip(line, line[1:]):
        cum.append(cum[-1] + dist(a, b))
    if not cum[-1]:
        return []
    scale = route.cum[-1] / cum[-1]
    # Grobe Marken alle 1,5 km, damit nicht jede Säule gegen die ganze Strecke gerechnet wird
    marks, seg = [], 0
    for k in range(int(cum[-1] // 1500) + 2):
        s = min(k * 1500.0, cum[-1])
        while seg < len(cum) - 2 and cum[seg + 1] < s:
            seg += 1
        p = at(line, cum, s)
        marks.append((p[0], p[1], seg))
    squeeze = math.cos(math.radians(marks[len(marks) // 2][0]))
    reach = ((max_off + 1200) / 111_000) ** 2
    out = []
    for x in stations:
        lat, lon = x["lat"], x["lon"]
        k, near = min(enumerate((lat - m[0]) ** 2 + ((lon - m[1]) * squeeze) ** 2 for m in marks), key=lambda e: e[1])
        if near > reach and x["id"] not in pin:
            continue
        lo, hi = marks[max(0, k - 1)][2], marks[min(len(marks) - 1, k + 1)][2] + 1
        s, off, seg = project((lat, lon), line, cum, lo, hi)
        if off > max_off and x["id"] not in pin:
            continue
        (ay, ax), (by, bx) = line[seg], line[min(seg + 1, len(line) - 1)]
        left = off > 15 and (bx - ax) * (lat - ay) > (by - ay) * (lon - ax)
        fast = left and off < 500 and route.highway and route.highway[min(bisect_left(route.cum, s * scale), len(route.highway)) - 1]
        if x.get("detour_s") is not None:
            one_way = max(10.0, x["detour_s"] / 2)
        else:
            one_way = 20.0 if off < 180 else 40 + off * 1.4 / 12.5
        out.append(x | {"s": s * scale, "off": off, "t": one_way / 60, "e_km": off * 1.4 / 1000, "course": bearing(at(line, cum, s - 1000), at(line, cum, s + 1000)),
                        "across": bool(fast and REST.search(f"{x.get('title', '')} {x.get('addr', '')}")),
                        "doubt": WRONG_SIDE if fast and off < 350 and x.get("detour_s") is None else 0.0})
    return sorted(out, key=lambda n: n["s"])


def thin(nodes, metres, limit=MAX_NODES):
    """Auf die aussichtsreichen eindampfen: je Abschnitt die besten nach Preis, nach Zeit, nach beidem und die Lieblinge."""
    if len(nodes) <= limit:
        return nodes
    length = max(8000.0, metres / 20)
    bins = {}
    for n in nodes:
        bins.setdefault(int(n["s"] // length), []).append(n)
    ranked = []
    for group in bins.values():
        ranked += [sorted(group, key=lambda n, w=w: n["score"][w]) for w in WEIGHT]
        ranked.append(sorted((n for n in group if n["liked"]), key=lambda n: n["score"]["balanced"]))
    keep = {n["id"]: n for n in nodes if n["pinned"]}
    for depth in range(6):
        extra = {r[depth]["id"]: r[depth] for r in ranked if len(r) > depth}
        if depth and len(keep | extra) > limit:
            break
        keep |= extra
    return sorted(keep.values(), key=lambda n: n["s"])


def optimise(nodes, need, minutes, soc0, opts):
    """Dynamische Programmierung in Schritten von einem Prozentpunkt.

    need[i], minutes[i]: Prozent und Fahrminuten vom Start bis zur Höhe des Knotens i auf der Route,
    letzter Eintrag ist das Ziel. Rückgabe: [(Knoten, Ankunft, Abfahrt)] oder None.
    """
    n, inf, size = len(nodes), float("inf"), 101
    arrive = [[inf] * size for _ in range(n + 1)]
    came = [[None] * size for _ in range(n + 1)]
    leave_from = [[None] * size for _ in range(n)]
    pins = [i for i, x in enumerate(nodes) if x["pinned"]]
    top, least = opts["max_charge"], opts["overhead"]

    def legs(i, best_soc):
        """Alle späteren Knoten, die mit best_soc in Reichweite liegen: (Knoten, Verbrauch, Fahrzeit, kleinster Akkustand dort)."""
        e0, t0 = (need[i] - nodes[i]["e_pct"], minutes[i] - nodes[i]["t"]) if i >= 0 else (0.0, 0.0)
        for j in range(i + 1, next((p for p in pins if p > i), n) + 1):
            if need[j] - e0 > best_soc:
                break
            if j < n:
                yield j, need[j] - e0 + nodes[j]["e_pct"], minutes[j] - t0 + nodes[j]["t"], opts["min_stop"]
            else:
                yield j, need[j] - e0, minutes[j] - t0, opts["arrival"]

    for j, use, t, floor in legs(-1, soc0):
        if soc0 - use >= floor and t < arrive[j][int(soc0 - use)]:
            arrive[j][int(soc0 - use)] = t
            came[j][int(soc0 - use)] = (-1, soc0)
    for i, node in enumerate(nodes):
        table, here, origins, costs = node["table"], arrive[i], leave_from[i], [inf] * size
        best, origin, extra = inf, None, least + node["penalty"]
        for soc in range(SHORTEST, size):
            # Abfahrt mit soc: billigste Ankunft mindestens zehn Punkte darunter.
            a = soc - SHORTEST
            if here[a] - table[a] < best:
                best, origin = here[a] - table[a], a
            if origin is not None:
                # Über der gewünschten Obergrenze nur, wenn es einen weiteren Stopp spart
                costs[soc] = best + table[soc] + extra + (FULLER * (soc - top) if soc > top else 0.0)
                origins[soc] = origin
        if origin is None:
            continue
        for j, use, t, floor in legs(i, 100):
            first = max(SHORTEST, math.ceil(use + floor))
            row, back, k = arrive[j], came[j], int(first - use)
            for soc in range(first, size):
                total = costs[soc] + t
                if total < row[k]:
                    row[k] = total
                    back[k] = (i, soc)
                k += 1
    k = min(range(size), key=arrive[n].__getitem__)
    if arrive[n][k] == inf:
        return None
    path, node, soc = [], n, k
    while True:
        prev, depart = came[node][soc]
        if prev < 0:
            break
        arrived = leave_from[prev][int(depart)]
        path.append((prev, arrived, int(depart)))
        node, soc = prev, arrived
    return path[::-1]


def gmaps(stops, dest):
    """Navigation ab dem aktuellen Standort. Google nimmt am Handy bis zu 3 Zwischenziele an, in der App bis 9."""
    q = {"api": "1", "destination": f"{dest['lat']:.6f},{dest['lon']:.6f}", "travelmode": "driving", "dir_action": "navigate"}
    if stops:
        q["waypoints"] = "|".join(f"{s['lat']:.6f},{s['lon']:.6f}" for s in stops[:9])
    return "https://www.google.com/maps/dir/?" + urlencode(q)


@dataclass
class Job:
    """Alles, was für eine Planung feststeht."""
    start: dict
    dest: dict
    route: object
    kwh: list
    veh: object
    soc: float
    arrival: float
    settings: dict
    now: float
    chill: float
    weather: object
    routes: dict = field(default_factory=dict)  # schon geholte Strecken über dieselben Stopps
    late: dict = field(default_factory=dict)    # Minuten, die eine Säule auf der echten Strecke mehr kostet als geschätzt
    tables: dict = field(default_factory=dict)  # Ladezeit je Leistung

    @property
    def p(self):
        return self.settings["plan"]

    def base(self, kw):
        if kw not in self.tables:
            self.tables[kw] = energy.charge_table(self.veh, kw, self.chill)
        return self.tables[kw]


@dataclass
class Fit:
    """Ein nachgerechneter Vorschlag."""
    picked: list
    stops: list
    full: object
    full_kwh: list
    levels: list
    relaxed: bool
    minutes: float  # samt Ladezeit und Unbequemlichkeit
    cost: float

    def effort(self, key):
        return self.minutes + WEIGHT[key] * self.cost


def words(names):
    return names[0] if len(names) == 1 else ", ".join(names[:-1]) + " und " + names[-1]


class Planner:
    def __init__(self, store, providers, factor):
        self.store, self.providers, self.factor = store, providers, factor
        self.late = OrderedDict()  # Säule: (Kurs, Minuten Umweg, Zeit). Aus früheren Plänen, damit der nächste weniger Strecken holen muss

    def vehicle(self, extra=1.0):
        return energy.Vehicle.from_settings(self.store.settings["car"], self.factor() * extra)

    async def plan(self, start, dest, soc, *, arrival_soc=None, exclude=(), pin=(), extra=1.0, weather=None, now=None, only=(), strategy=None, variants=False, again=True, step=lambda text: None):
        """start, dest: {lat, lon, name}. extra: Aufschlag auf den Verbrauch, etwa aus der laufenden Fahrt.

        only: nur diese Betreiber, wenn es damit geht. variants: auch die günstigste und die schnellste Lösung und alle Säulen am Weg.
        step: bekommt während der Rechnung einen kurzen Text, was gerade läuft."""
        settings = self.store.settings
        p = settings["plan"]
        strategy = strategy if strategy in WEIGHT else p["strategy"]
        if not 1 <= soc <= 100:
            raise PlanError("Der Akkustand fehlt")
        a, b = (start["lat"], start["lon"]), (dest["lat"], dest["lon"])
        if dist(a, b) < 150:
            raise PlanError("Start und Ziel liegen am selben Ort")
        if dist(a, b) > 1_800_000:
            raise PlanError("Das Ziel ist zu weit weg")
        arrival = p["arrival_soc"] if arrival_soc is None else max(3, min(90, arrival_soc))
        now = time.time() if now is None else now
        later = now if now > time.time() + 900 else None
        exclude, pin = set(exclude), set(pin)
        spent, mark = {}, [time.monotonic()]

        def lap(name):
            t = time.monotonic()
            spent[name], mark[0] = round(spent.get(name, 0) + t - mark[0], 1), t

        step("Strecke und Verkehr werden geholt")
        try:
            route = await self.providers.route([a, b], p["cruise_kmh"], depart=later)
            if weather is None:
                m = route.metres
                weather = await self.providers.weather([at(route.points, route.cum, m * f) for f in (0.1, 0.5, 0.9)], when=later)
        except ProviderError as e:
            raise PlanError(str(e)) from None
        lap("route")
        veh = self.vehicle(extra)
        warnings = []
        if not weather.known:
            warnings.append("Wetter nicht verfügbar, gerechnet mit 10 °C ohne Wind")

        kwh = profile(route, veh, weather)
        job = Job(start, dest, route, kwh, veh, float(soc), arrival, settings, now, energy.battery_factor(weather.temp, p["precondition"]), weather)
        direct = soc - kwh[-1] / veh.cap * 100
        more = {"direct_soc": round(direct, 1), "strategy": strategy, "only": list(only), "hints": [], "variants": [], "way": []}
        if direct >= arrival and not pin:
            return self._result(job, None, warnings, "", []) | more

        # (Breite, Mindestleistung, nur diese Betreiber, auch Läden, die dann zu haben)
        slow = min(SLOW_KW, p["min_power_kw"])
        stages = [(CORRIDOR_M, p["min_power_kw"], (), False)]
        if only:  # wer nur bestimmte Betreiber will, nimmt dafür auch einen Umweg
            stages[:0] = [(m, min(50, p["min_power_kw"]), tuple(only), True) for m in (CORRIDOR_M, WIDE_M)]
        if p["min_power_kw"] > 50:
            stages.append((CORRIDOR_M, slow, (), False))
        stages += [(WIDE_M, slow, (), False), (WIDE_M, slow, (), True)]
        pool, problem, hints, main = {}, None, more["hints"], None
        for width, floor_kw, names, shut in stages:
            if width not in pool:
                step(f"{route.metres / 1000:.0f} km Strecke, Säulen am Weg werden geholt")
                try:
                    pool[width] = await self.providers.stations(route, corridor_m=width, min_kw=SLOW_KW)
                except ProviderError as e:
                    raise PlanError(str(e)) from None
                lap("sites")
            found, source = pool[width]
            spots = await asyncio.to_thread(self._spots, job, found, width, floor_kw, names, exclude, pin, shut)
            nodes = thin([n for n in spots if not n["why"] or n["pinned"]], route.metres)
            liked = [n for n in nodes if n["liked"]]
            step(f"{sum(1 for n in spots if not n['why'])} Säulen am Weg, Preise und Ladezeiten werden verglichen")
            job.late |= {n["id"]: self.late[n["id"]][1] for n in nodes if self._same_way(n)}
            keys, jobs = [strategy], [self._stops(nodes, job, strategy)]
            if variants:
                keys += [k for k in WEIGHT if k != strategy]
                jobs += [self._stops(nodes, job, k, 4) for k in keys[1:]]
                if liked and len(liked) < len(nodes) and not only:
                    keys.append("liked")
                    jobs.append(self._stops(liked, job, "balanced", 4))
            main, *others = await asyncio.gather(*jobs, return_exceptions=True)
            if isinstance(main, BaseException):
                raise main
            if main:
                break
            if not names:
                problem = problem or self._why(nodes, soc, veh, kwh, route)
        else:
            raise PlanError(problem)
        if only and not names:
            hints.append(f"Nur mit {words(list(only))} reicht es nicht, deshalb sind alle Betreiber dabei")
        if not names and floor_kw < p["min_power_kw"]:
            hints.append(f"Ab {p['min_power_kw']:.0f} kW passt nichts, deshalb auch langsamere Säulen")
        if width == WIDE_M:
            hints.append(f"Direkt an der Strecke passt nichts{f' von {words(list(names))}' if names else ''}, deshalb auch Säulen bis 12 km daneben")
        if shut and not names and any(s["open"][0] == hours.MAYBE for s in main.stops):
            hints.append("Es reicht nur mit einer Säule am Supermarkt, der dann zu hat")
        if p["prefer"] and not liked and not only:
            one = len(p["prefer"]) == 1
            gone = any(n["liked"] for n in spots)
            hints.append(f"{words(p['prefer'])} {('hat' if one else 'haben') if gone else 'liegt' if one else 'liegen'} {'am Weg gerade nichts Passendes' if gone else 'nicht auf dem Weg'}, deshalb zählen alle Betreiber")
        if source == "Zwischenspeicher":
            warnings.append("Säulen aus dem Zwischenspeicher, die Quelle antwortet gerade nicht")
        fits = {k: f for k, f in zip(keys, [main, *others]) if isinstance(f, Fit)}
        # Erst die echte Strecke zeigt, was ein Vorschlag wirklich kostet. Passt ein anderer besser zur Vorliebe, gewinnt er
        fits[strategy] = min((f for f in fits.values() if not f.relaxed or main.relaxed), key=lambda f: f.effort(strategy))
        results, seen = {}, {}
        for key, fit in fits.items():
            same = tuple((s["id"], round(target)) for s, (_, target) in zip(fit.stops, fit.levels))
            if same not in seen:
                notes = [f"Knapp: Mit {p['min_stop_soc']} % Reserve geht es nicht, geplant mit weniger"] if fit.relaxed else []
                seen[same] = self._result(job, fit, warnings + notes, source, spots)
            results[key] = seen[same]
        lap("search")
        step("Belegung an den gewählten Säulen wird geprüft")
        broken = await self._refresh(seen.values())
        lap("status")
        if broken and again:
            got = await self.plan(start, dest, soc, arrival_soc=arrival_soc, exclude=exclude | {s["id"] for s in broken}, pin=pin - {s["id"] for s in broken}, extra=extra, weather=weather,
                                  now=now, only=only, strategy=strategy, variants=variants, again=False, step=step)
            got["hints"].append(f"{words(sorted({s['name'] for s in broken}))} fällt aus, die Säulen dort melden eine Störung")
            return got
        result = results[strategy]
        result["source"]["seconds"] = spent
        if variants:
            more["variants"] = self._label(results, strategy)
            inside = {s["id"] for r in results.values() for s in r["stops"]}
            more["way"] = [self._way(n, job, inside) for n in spots if n["why"] != "raus"]
        return result | more

    # ---------- Säulen bewerten ----------

    def _spots(self, job, found, width, floor_kw, only, exclude, pin, shut=False):
        """Säulen auf der Strecke mit Preis, Öffnung und Punktzahl. why sagt, warum eine nicht in Frage kommt."""
        p, veh, out = job.p, job.veh, along(found, job.route, width * 1.5, pin)
        avoid = [x.lower() for x in p["avoid"] if x.strip()]
        prefer = [x.lower() for x in p["prefer"] if x.strip()]
        only = [x.lower() for x in only]
        for n in out:
            name, low = n["name"], (n["name"] + " " + n.get("title", "")).lower()
            land = n.get("land") or "DE"
            used = interp(job.route.cum, job.kwh, n["s"]) / veh.cap * 100
            pause = 30 * max(0, math.ceil((used - job.soc + 15) / 60))  # grob: so viel wurde bis dahin geladen
            eta = job.now + interp(job.route.cum, job.route.secs, n["s"]) + pause * 60
            offer = prices.offer(job.settings, name, n["kw"], eta, n.get("tar") or (), land)
            times = n["times"] if n.get("times") else hours.from_osm(n.get("hours"))
            n["times"], n["open"] = times, hours.during(name, times, eta, 35, land)
            base = job.base(n["kw"])
            mins, need = base[76] - base[15], 0.61 * veh.cap / energy.DC_LOSS
            fresh = time.time() - (n.get("st") or 0)
            if n["open"][0] == hours.MAYBE and n.get("busy") and fresh < 1800 and eta - time.time() < 3600:
                n["open"] = hours.OPEN, "Laden hat zu, dort lädt aber gerade jemand"
            state = opendata.avail(n) if n.get("src") == "open" and fresh < 3 * 3600 else None
            penalty = {0: 2.0, 1: 8.0, 2: 2.0, 3: 0.8}.get(n["count"] - (state["down"] if state else 0), 0.0) + next((v for k, v in QUIRKS.items() if k in low), 0.0)
            penalty += 0 if n.get("kw_known", True) else 6.0
            penalty += 12.0 if n["open"][0] == hours.MAYBE else 0.0
            penalty += 5.0 if state and not state["free"] and fresh < 1800 and eta - time.time() < 3600 else 0.0
            n |= {"offer": offer, "ct": offer["ct"], "base": base, "mins": mins, "eta": eta, "state": state, "pinned": n["id"] in pin, "liked": any(x in low for x in prefer)}
            n["penalty"] = penalty - (1.5 if n["liked"] else 0.0)
            euro = prices.cost(offer, need, mins)
            n["score"] = {k: 2 * n["t"] + n["doubt"] + mins + w * euro + n["penalty"] for k, w in WEIGHT.items()}
            broken = n.get("down") and not n.get("free") and not n.get("busy") and fresh < 3 * 3600  # was nicht gestört ist, meldet nichts
            n["why"] = ("raus" if n["id"] in exclude else "ausgeschlossen" if any(x in low for x in avoid) else "Gegenrichtung" if n["across"] else "gestört" if broken
                        else "geschlossen" if n["open"][0] == hours.SHUT else "evtl. aus" if n["open"][0] == hours.MAYBE and not shut else "zu langsam" if n["kw"] < floor_kw else "Filter" if only and name.lower() not in only else "")
        return out

    def _way(self, n, job, inside):
        """Kurzfassung für Liste und Karte."""
        o = n["offer"]
        return {"id": n["id"], "name": n["name"], "addr": n.get("addr") or f"Bei Kilometer {n['s'] / 1000:.0f}", "lat": n["lat"], "lon": n["lon"], "kw": n["kw"], "count": n["count"], "ct": round(o["ct"], 1), "lo": o["lo"], "how": o["how"], "kind": o["kind"],
                "sure": o["sure"], "fee": prices.fee_text(o), "spot": o["spot"], "avail": n["state"], "km": round(n["s"] / 1000), "detour": round(2 * n["t"]), "open": list(n["open"]), "why": n["why"], "land": n.get("land") or "DE", "plugs": n.get("plugs") or [[n["kw"], n["count"]]],
                "liked": n["liked"], "plan": n["id"] in inside, "soc": round(job.soc - interp(job.route.cum, job.kwh, n["s"]) / job.veh.cap * 100), "eur": round(prices.cost(o, 0.61 * job.veh.cap / energy.DC_LOSS, n["mins"]), 2),
                "min": round(n["mins"])}

    @staticmethod
    def _label(results, strategy):
        """Varianten benennen, nach den nachgerechneten Zahlen. Wer kaum spart oder kaum schneller ist, bekommt keine eigene Karte."""
        rec = results[strategy]
        out = [{"tags": ["rec"], "plan": rec}]

        def tag(name, plan):
            row = next((r for r in out if r["plan"] is plan), None)
            if row:
                row["tags"].append(name)
            else:
                out.append({"tags": [name], "plan": plan})

        cheap = min(results.values(), key=lambda r: (round(r["cost"], 1), r["total_min"]))
        fast = min(results.values(), key=lambda r: (round(r["total_min"]), r["cost"]))
        tag("cheap", rec if rec["cost"] - cheap["cost"] < 0.5 else cheap)
        tag("fast", rec if rec["total_min"] - fast["total_min"] < 2 else fast)
        if "liked" in results:
            tag("liked", results["liked"])
        return out

    async def _refresh(self, plans):
        """Belegung der gewählten Säulen frisch holen. Rückgabe: Säulen, an denen alles gestört ist."""
        stops = {}
        for plan in plans:
            for s in plan["stops"]:
                stops.setdefault(s["id"], []).append(s)
        async def ask(stop):
            soon = stop["eta"] - time.time() < 3600
            if stop["avail"] and time.time() - (stop["st"] or 0) < (300 if soon else 1800):  # frisch genug
                return stop["avail"]
            return await self.providers.availability(stop)

        jobs = [asyncio.create_task(ask(rows[0])) for rows in stops.values()]
        if jobs:
            await asyncio.wait(jobs, timeout=PATIENCE_S)
        got = [t.result() if t.done() and not t.cancelled() and not t.exception() else t.cancel() for t in jobs]
        broken = []
        for rows, state in zip(stops.values(), got):
            state = state if isinstance(state, dict) else rows[0]["avail"]
            for s in rows:
                s["avail"] = state
            if state and state.get("down", 0) >= state["total"] > 0:
                broken.append(rows[0])
        return broken

    # ---------- Suchen und nachrechnen ----------

    def _same_way(self, n):
        """Kennt ein früherer Plan den Umweg zu dieser Säule in dieser Richtung?"""
        got = self.late.get(n["id"])
        return bool(got) and abs((got[0] - n["course"] + 180) % 360 - 180) < 50 and time.time() - got[2] < 7 * 86400

    async def _stops(self, nodes, job, key, rounds=6):
        """Beste Stopps suchen und auf der echten Route über die Säulen nachrechnen. Was die echte Route über Umwege verrät, wissen dann alle Vorschläge."""
        safety, best = 1.0, None
        a, b = (job.start["lat"], job.start["lon"]), (job.dest["lat"], job.dest["lon"])
        for _ in range(rounds):
            known = dict(job.late)
            ready = self._prepare(nodes, job, key, known, safety)
            picked, relaxed = await asyncio.to_thread(self._search, ready, job, safety)
            if picked is None:
                break
            stops = [ready[i] for i, _, _ in picked]
            ids = tuple(s["id"] for s in stops)
            full = job.routes.get(ids)
            if full is None:
                try:
                    full = await self.providers.route([a] + [(s["lat"], s["lon"]) for s in stops] + [b], job.p["cruise_kmh"], depart=job.now if job.now > time.time() + 900 else None)
                except ProviderError as e:
                    raise PlanError(str(e)) from None
                job.routes[ids] = full
            full_kwh = profile(full, job.veh, job.weather)
            levels = self._fit(picked, full, full_kwh, job.veh, job.soc, job.arrival, job.p, relaxed)
            over = self._detours(stops, full, job.route)
            if levels is None:
                safety += 0.04
                continue
            minutes, cost = full.secs[-1] / 60, 0.0
            for i, (s, (level, target)) in enumerate(zip(stops, levels)):
                mins = max(1.0, interp(PERCENT, s["base"], target) - interp(PERCENT, s["base"], max(0, level)))
                minutes += mins + job.p["overhead_min"] + BOTHER + nodes[picked[i][0]]["penalty"]
                cost += prices.cost(s["offer"], (target - level) / 100 * job.veh.cap / energy.DC_LOSS, mins)
            fit = Fit(picked, stops, full, full_kwh, levels, relaxed, minutes, cost)
            if best is None or fit.effort(key) < best.effort(key):
                best = fit
            news = False
            for stop, metres in zip(stops, over):
                late = max(0.0, metres - 1500) / 1000 * 0.9
                job.late[stop["id"]] = late
                self.late[stop["id"]] = stop["course"], late, time.time()
                self.late.move_to_end(stop["id"])
                news = news or late > known.get(stop["id"], stop["doubt"]) + 1.5 and not stop["pinned"]
            while len(self.late) > 2000:
                self.late.popitem(last=False)
            if not news:
                break
        return best

    @staticmethod
    def _detours(stops, full, direct):
        """Meter je Stopp, die erst die echte Strecke zeigt: falsche Fahrtrichtung, lange Abfahrt."""
        marks = [0.0] + [s["s"] for s in stops] + [direct.cum[-1]]
        side = [0.0] + [s["e_km"] * 1000 for s in stops] + [0.0]
        ends = [0] + full.legs
        over = [0.0] * (len(stops) + 2)
        for i in range(len(ends) - 1):
            more = full.cum[ends[i + 1]] - full.cum[ends[i]] - (marks[i + 1] - marks[i]) - side[i] - side[i + 1]
            share = 0.5 if 0 < i and i + 1 < len(ends) - 1 else 1.0  # zwischen zwei Stopps trägt jeder die Hälfte
            for k in (i, i + 1):
                over[k] += more * share
        return over[1:-1]

    @staticmethod
    def _prepare(nodes, job, key, late, safety):
        """Aufwand je Prozentpunkt: Zeit an der Säule plus Kosten, beides in Minuten."""
        w, out = WEIGHT[key], []
        for n in nodes:
            o = n["offer"]
            per_point = job.veh.cap / 100 / energy.DC_LOSS * o["ct"] / 100 * w
            rate = o["time"][0][1] if o["time"] and not o["time"][0][0] else 0.0
            parked = prices.time_cost([x for x in o["time"] if x[0]], n["mins"])
            stretch = 1 + w * rate / 60
            out.append(n | {"table": [t * stretch + per_point * k for k, t in enumerate(n["base"])], "e_pct": safety * n["e_km"] * 0.17 * job.veh.factor / job.veh.cap * 100,
                            "penalty": n["penalty"] + w * (o["start"] + parked) + late.get(n["id"], n["doubt"])})
        return out

    @staticmethod
    def _search(nodes, job, safety):
        p, route, kwh, veh = job.p, job.route, job.kwh, job.veh
        need = [safety * interp(route.cum, kwh, n["s"]) / veh.cap * 100 for n in nodes] + [safety * kwh[-1] / veh.cap * 100]
        minutes = [interp(route.cum, route.secs, n["s"]) / 60 for n in nodes] + [route.secs[-1] / 60]
        opts = {"min_stop": p["min_stop_soc"], "arrival": job.arrival, "max_charge": p["max_charge_soc"], "overhead": p["overhead_min"] + BOTHER}
        picked = optimise(nodes, need, minutes, job.soc, opts)
        if picked:
            return picked, False
        # Dann knapper ankommen.
        for change in ({"min_stop": min(5, p["min_stop_soc"])}, {"min_stop": min(3, p["min_stop_soc"]), "arrival": min(job.arrival, 8)}):
            picked = optimise(nodes, need, minutes, job.soc, opts | change)
            if picked:
                return picked, True
        return None, False

    @staticmethod
    def _fit(picked, full, full_kwh, veh, soc, arrival, p, relaxed):
        """Akkustände auf der echten Route. None, wenn eine Etappe nicht reicht."""
        floor = min(3, p["min_stop_soc"]) if relaxed else p["min_stop_soc"] - 1
        ends = [0] + full.legs
        use = [(full_kwh[ends[i + 1]] - full_kwh[ends[i]]) / veh.cap * 100 for i in range(len(ends) - 1)]
        out, level = [], soc
        for i, (_, _, depart) in enumerate(picked):
            level -= use[i]
            if level < floor:
                return None
            last = i == len(picked) - 1
            needed = use[i + 1] + ((min(arrival, 8) if relaxed else arrival) if last else p["min_stop_soc"] + 1)
            target = max(depart, math.ceil(needed), math.ceil(level) + 3)
            if target > 100:
                return None
            # Mehr als nötig lädt nur, wer an der nächsten Säule langsamer oder teurer lädt. Beim letzten Stopp genau so viel wie nötig.
            if last:
                target = max(math.ceil(needed), math.ceil(level) + 3)
            out.append((level, float(min(100, target))))
            level = out[-1][1]
        return out

    @staticmethod
    def _why(nodes, soc, veh, kwh, route):
        reach = next((c for c, e in zip(route.cum, kwh) if e / veh.cap * 100 > soc - 3), route.metres) / 1000
        if not nodes:
            return "Entlang der Route sind keine passenden Säulen bekannt"
        if not any(soc - (interp(route.cum, kwh, n["s"]) + n["e_km"] * 0.17) / veh.cap * 100 >= 5 for n in nodes):
            return f"Mit {soc:.0f} % kommst du rund {reach:.0f} km weit, das reicht nicht sicher bis zur ersten Säule am Weg. Vorher in der Nähe laden"
        return "Zwischen zwei Säulen reicht der Akku nicht"

    # ---------- Ergebnis ----------

    def _result(self, job, fit, warnings, source, nodes):
        p, veh, weather = job.p, job.veh, job.weather
        route, kwh = (fit.full, fit.full_kwh) if fit else (job.route, job.kwh)
        stops = list(zip(fit.stops, fit.levels)) if fit else []
        ends = [0] + route.legs
        legs, out_stops, clock, level = [], [], job.now, job.soc
        charge_min = cost = 0.0
        exact = True
        for i in range(len(ends) - 1):
            a, b = ends[i], ends[i + 1]
            use = kwh[b] - kwh[a]
            leg = {"km": (route.cum[b] - route.cum[a]) / 1000, "min": (route.secs[b] - route.secs[a]) / 60, "kwh": use,
                   "soc0": level, "soc1": level - use / veh.cap * 100}
            legs.append(leg)
            clock += leg["min"] * 60
            level = leg["soc1"]
            if i < len(stops):
                s, (_, target) = stops[i]
                land = s.get("land") or "DE"
                mins = max(1.0, interp(PERCENT, s["base"], target) - interp(PERCENT, s["base"], max(0, level)))
                paid = (target - level) / 100 * veh.cap / energy.DC_LOSS
                offer = prices.offer(job.settings, s["name"], s["kw"], clock, s.get("tar") or (), land)
                euro = prices.cost(offer, paid, mins)
                shown = hours.during(s["name"], s["times"], clock, mins, land)
                out_stops.append({
                    "id": s["id"], "name": s["name"], "title": s.get("title", ""), "addr": s.get("addr") or f"Bei Kilometer {route.cum[b] / 1000:.0f}", "lat": s["lat"], "lon": s["lon"],
                    "kw": s["kw"], "count": s["count"], "s": route.cum[b], "soc0": level, "soc1": target, "min": mins, "kwh": paid, "cost": euro,
                    "ct": offer["ct"], "lo": offer["lo"], "ct_label": offer["how"], "ct_kind": offer["kind"], "ct_exact": offer["sure"], "fee": prices.fee_text(offer), "spot": offer["spot"],
                    "hours": shown[1], "open": shown[0], "avail_id": s.get("avail_id"), "src": s.get("src"), "land": land, "ac": False, "st": s.get("st"), "avail": s["state"],
                    "note": "Kabel an älteren Säulen sind kurz, evtl. quer parken" if any(k in s["name"].lower() for k in QUIRKS) else "",
                    "eta": clock, "leave": clock + (mins + p["overhead_min"]) * 60,
                    "alts": self._alternatives(s, nodes, stops)})
                clock += (mins + p["overhead_min"]) * 60
                charge_min += mins + p["overhead_min"]
                cost += euro
                exact = exact and offer["sure"]
                level = target
        drive = route.secs[-1] / 60
        km = route.metres / 1000
        maybe = [s["name"] for s in out_stops if s["open"] == hours.MAYBE]
        plan = {
            "id": secrets.token_urlsafe(9), "ts": int(job.now), "from": job.start, "to": job.dest, "soc": round(job.soc, 1), "arrival_target": job.arrival,
            "arrival_soc": level, "km": km, "drive_min": drive, "charge_min": charge_min, "total_min": drive + charge_min, "eta": clock,
            "kwh": kwh[-1], "per100": kwh[-1] / km * 100, "cost": cost, "cost_exact": exact, "legs": legs, "stops": out_stops,
            "weather": {"temp": round(weather.temp, 1), "wind": round(weather.wind * 3.6), "rain": weather.rain, "known": weather.known},
            "factor": round(veh.factor, 3), "source": {"route": route.source, "stations": source, "delay_min": round(route.delay / 60)},
            "warnings": warnings + ([f"Bei {words(maybe)} hat der Laden dann zu, die Säule ist evtl. aus"] if maybe else []) + list(self.providers.notes.values()), "gmaps": gmaps(out_stops, job.dest),
            "line": encode(simplify(route.points, 30)),
            "soc_line": self._soc_line(route, kwh, veh, job.soc, stops, ends),
        }
        plan["_track"] = self._track(route, kwh, veh)
        return plan

    @staticmethod
    def _soc_line(route, kwh, veh, soc, stops, ends):
        """Akkustand über der Strecke für das Diagramm: [km, %]."""
        out, level, base = [], float(soc), 0
        for i in range(len(ends) - 1):
            a, b = ends[i], ends[i + 1]
            for k in range(13):
                s = route.cum[a] + (route.cum[b] - route.cum[a]) * k / 12
                out.append([round(s / 1000, 1), round(level - (interp(route.cum, kwh, s) - kwh[a]) / veh.cap * 100, 1)])
            level = out[-1][1]
            if i < len(stops):
                level = stops[i][1][1]
                out.append([out[-1][0], round(level, 1)])
        return out

    @staticmethod
    def _track(route, kwh, veh):
        """Ausgedünnte Strecke für die Überwachung während der Fahrt."""
        keep = simplify(route.points, 15)
        pick, k = [], 0
        wanted = iter(keep)
        target = next(wanted)
        for i, pt in enumerate(route.points):
            if pt == target:
                pick.append(i)
                target = next(wanted, None)
                if target is None:
                    break
        if pick[-1] != len(route.points) - 1:
            pick.append(len(route.points) - 1)
        return {"pts": [[round(route.points[i][0], 6), round(route.points[i][1], 6)] for i in pick],
                "cum": [round(route.cum[i], 1) for i in pick], "kwh": [round(kwh[i], 4) for i in pick],
                "secs": [round(route.secs[i], 1) for i in pick], "cap": veh.cap}

    @staticmethod
    def _alternatives(station, nodes, stops):
        """Gute Säulen in der Nähe eines Stopps, falls er nicht passt."""
        taken = {s["id"] for s, _ in stops}
        near = [n for n in nodes if n["id"] not in taken and not n["why"] and abs(n["s"] - station["s"]) < 35_000]
        near.sort(key=lambda n: abs(n["s"] - station["s"]) / 6000 + n["score"]["balanced"])
        return [{"id": n["id"], "name": n["name"], "addr": n.get("addr", ""), "kw": n["kw"], "count": n["count"], "ct": n["ct"], "ct_exact": n["offer"]["sure"], "how": n["offer"]["how"], "kind": n["offer"]["kind"],
                 "avail": n["state"], "delta_km": round((n["s"] - station["s"]) / 1000), "detour_min": round(n["t"] * 2)} for n in near[:6]]
