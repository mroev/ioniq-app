"""Die eigentliche Suche: welche Säulen, wie viel laden.

Dynamische Programmierung über (Ort, Akkustand) in Schritten von einem Prozentpunkt. Orte sind Säulen und Zwischenziele in der
Reihenfolge der Strecke. An einer Säule hält das Auto oder fährt vorbei, an einem Zwischenziel hält es immer, laden kann es dort nebenbei.
Eine Suche über 80 Säulen dauert wenige Millisekunden.
"""

import math
import re
from bisect import bisect_left

from .geo import at, bearing, dist, project, simplify

INF = float("inf")
SHORTEST = 10   # Prozentpunkte, für weniger lohnt sich kein Halt
FULLER = 0.3    # Minuten je Prozentpunkt über der gewünschten Obergrenze
UNMET = 25.0    # Minuten, die ein Pausenwunsch wert ist, den kein Halt erfüllt
NOTHING = ((0, 0),)  # erfüllt keinen Wunsch
PLUG = 4.0      # Minuten Mühe, am Zwischenziel eine Säule zu suchen und einzustecken
MAX_NODES = 80  # je Etappe
WRONG_SIDE = 3.0  # Minuten Vorbehalt für Säulen dicht links der Autobahn, bis die echte Strecke es klärt
# Rastanlagen kennen nur eine Fahrtrichtung. Liegt eine links der Autobahn, gehört sie zur Gegenrichtung
REST = re.compile(r"rastst(?:ä|ae)tte|rastanlage|rastplatz|\bPWC\b|\bBAB ?\d|verzorgingsplaats", re.I)


def along(stations, route, max_off, pin=()):
    """Säulen auf die Strecke legen: Meter ab Start, Abstand, Umweg. Führt sie zweimal an einer Säule vorbei (hin und zurück), gibt es sie je Etappe."""
    out, begin = [], 0
    for leg, end in enumerate(route.legs or [len(route.points) - 1]):
        out += _along(stations, route, max_off, pin, leg, begin, end)
        begin = end
    return sorted(out, key=lambda n: n["s"])


def _along(stations, route, max_off, pin, leg, begin, end):
    points, start = route.points[begin:end + 1], route.cum[begin]
    if len(points) < 2:
        return []
    line = simplify(points, 25)
    cum = [0.0]
    for a, b in zip(line, line[1:]):
        cum.append(cum[-1] + dist(a, b))
    if not cum[-1]:
        return []
    scale = (route.cum[end] - start) / cum[-1]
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
        key = x["id"] if leg == 0 else f"{x['id']}@{leg}"
        wanted = key in pin
        k, near = min(enumerate((lat - m[0]) ** 2 + ((lon - m[1]) * squeeze) ** 2 for m in marks), key=lambda e: e[1])
        if near > reach and not wanted:
            continue
        lo, hi = marks[max(0, k - 1)][2], marks[min(len(marks) - 1, k + 1)][2] + 1
        s, off, seg = project((lat, lon), line, cum, lo, hi)
        if off > max_off and not wanted:
            continue
        (ay, ax), (by, bx) = line[seg], line[min(seg + 1, len(line) - 1)]
        left = off > 15 and (bx - ax) * (lat - ay) > (by - ay) * (lon - ax)
        here = start + s * scale
        fast = left and off < 500 and route.highway and route.highway[min(max(bisect_left(route.cum, here), 1), len(route.highway)) - 1]
        if x.get("detour_s") is not None:
            one_way = max(10.0, x["detour_s"] / 2)
        else:
            one_way = 20.0 if off < 180 else 40 + off * 1.4 / 12.5
        out.append(x | {"key": key, "leg": leg, "s": here, "off": off, "t": one_way / 60, "e_km": off * 1.4 / 1000, "course": bearing(at(line, cum, s - 1000), at(line, cum, s + 1000)),
                        "across": bool(fast and REST.search(f"{x.get('title', '')} {x.get('addr', '')}")),
                        "doubt": WRONG_SIDE if fast and off < 350 and x.get("detour_s") is None else 0.0})
    return out


def thin(nodes, metres, weights, limit=MAX_NODES):
    """Auf die aussichtsreichen eindampfen: je Abschnitt die besten nach Preis, nach Zeit, nach beidem und die Lieblinge."""
    if len(nodes) <= limit:
        return nodes
    length = max(8000.0, metres / 20)
    bins = {}
    for n in nodes:
        bins.setdefault((n["leg"], int(n["s"] // length)), []).append(n)
    ranked = []
    for group in bins.values():
        ranked += [sorted(group, key=lambda n, w=w: n["score"][w]) for w in weights]
        ranked.append(sorted((n for n in group if n["liked"]), key=lambda n: n["score"]["balanced"]))
        ranked.append(sorted((n for n in group if len(n.get("gives", ())) > 1), key=lambda n: n["score"]["balanced"]))
    keep = {n["key"]: n for n in nodes if n["pinned"]}
    for depth in range(6):
        extra = {r[depth]["key"]: r[depth] for r in ranked if len(r) > depth}
        if depth and len(keep | extra) > limit:
            break
        keep |= extra
    return sorted(keep.values(), key=lambda n: n["s"])


def _ahead(nodes):
    """Je Knoten (und für den Start bei -1) der nächste, an dem kein Weg vorbeiführt."""
    n = len(nodes)
    out, last = [n] * (n + 1), n
    for i in range(n - 1, -1, -1):
        out[i + 1] = last
        if nodes[i]["pinned"]:
            last = i
    return [last, *out[1:]]


def _hops(i, nodes, need, minutes, opts, stop):
    """Alle Knoten, die von i aus ohne weiteren Halt kommen können: (Knoten, Verbrauch, Fahrzeit, kleinster Akkustand dort)."""
    n = len(nodes)
    # e_pct: Umweg hin und Vorheizen, spent: nur der Umweg, denn zurück auf die Strecke heizt nichts mehr
    e0, t0 = (need[i] - nodes[i].get("spent", nodes[i]["e_pct"]), minutes[i] - nodes[i]["t"]) if i >= 0 else (0.0, 0.0)
    for j in range(i + 1, stop + 1):
        if need[j] - e0 > 100:
            break
        if j < n:
            yield j, need[j] - e0 + nodes[j]["e_pct"], minutes[j] - t0 + nodes[j]["t"], opts["min_stop"]
        else:
            yield j, need[j] - e0, minutes[j] - t0, opts["arrival"]


def optimise(nodes, need, minutes, soc0, opts):
    """Beste Folge von Halten.

    nodes: Säulen und Zwischenziele nach Strecke. need[i], minutes[i]: Prozent und Fahrminuten vom Start bis zur Höhe des Knotens i,
    letzter Eintrag ist das Ziel. opts: min_stop, arrival, max_charge, overhead und goals, die Zahl der Wünsche, die irgendein Halt
    erfüllen soll. Welche das an einer Säule sind, steht in gives: [(Bitmuster, so viele Minuten muss die Ladung dafür dauern)].
    Rückgabe: (Aufwand in Minuten, [(Knoten, Ankunft, Abfahrt, Säule am Zwischenziel)]) oder None."""
    n, size, layers = len(nodes), 101, 1 << opts.get("goals", 0)
    # Je Satz erfüllter Wünsche eine eigene Tabelle (Ort, Akkustand)
    arrive = [[[INF] * size for _ in range(n + 1)] for _ in range(layers)]
    came = [[[None] * size for _ in range(n + 1)] for _ in range(layers)]
    left = [{} for _ in range(n)]  # je Satz und Abfahrtsstand: (Ankunftsstand, Nummer der Säule am Zwischenziel, Satz davor)
    ahead = _ahead(nodes)
    for j, use, t, floor in _hops(-1, nodes, need, minutes, opts, ahead[0]):
        level = soc0 - use
        if level >= floor and t < arrive[0][j][int(level)]:
            arrive[0][j][int(level)] = t
            came[0][j][int(level)] = (-1, soc0)
    top, extra0 = opts["max_charge"], opts["overhead"]
    for i, node in enumerate(nodes):
        reached = [have for have in range(layers) if min(arrive[have][i]) < INF]
        if not reached:
            if node["pinned"]:
                return None
            continue
        halt, out = node.get("halt"), {}
        for have in reached:
            here = arrive[have][i]
            if halt:
                costs, origins = out.setdefault(have, ([INF] * size, [None] * size))
                for soc in range(size):
                    if here[soc] < INF:
                        costs[soc], origins[soc] = here[soc], (soc, None, have)
                # Laden während des Aufenthalts kostet Geld, aber keine Zeit
                for k, fill in enumerate(node.get("fills") or ()):
                    table, point, span = fill["table"], fill["point"], fill["span"]
                    for soc in range(5, size):
                        for a in range(soc - 5, -1, -1):
                            if table[soc] - table[a] > span:
                                break
                            c = here[a] + point * (soc - a) + PLUG
                            if c < costs[soc]:
                                costs[soc], origins[soc] = c, (a, k, have)
                continue
            table, extra = node["table"], extra0 + node["penalty"]
            for mask, stay in node["gives"] if layers > 1 else NOTHING:
                costs, origins = out.setdefault(have | mask, ([INF] * size, [None] * size))
                best, origin, a, base = INF, None, 0, node["base"] if stay else None
                for soc in range(SHORTEST, size):
                    # Abfahrt mit soc: billigste Ankunft mindestens zehn Punkte darunter, für die Pause auch lange genug davor
                    while a <= soc - SHORTEST and (not stay or base[soc] - base[a] >= stay):
                        if here[a] - table[a] < best:
                            best, origin = here[a] - table[a], (a, None, have)
                        a += 1
                    if origin is not None:
                        # Über der gewünschten Obergrenze nur, wenn es einen weiteren Stopp spart
                        c = best + table[soc] + extra + (FULLER * (soc - top) if soc > top else 0.0)
                        if c < costs[soc]:
                            costs[soc], origins[soc] = c, origin
        left[i] = {then: origins for then, (_, origins) in out.items()}
        for j, use, t, floor in _hops(i, nodes, need, minutes, opts, ahead[i + 1]):
            first = max(0 if halt else SHORTEST, math.ceil(use + floor))
            for then, (costs, _) in out.items():
                row, back, k = arrive[then][j], came[then][j], int(first - use)
                for soc in range(first, size):
                    total = costs[soc] + t
                    if total < row[k]:
                        row[k] = total
                        back[k] = (i, soc)
                    k += 1
    effort, have, k = min((arrive[have][n][k] + UNMET * (layers - 1 ^ have).bit_count(), have, k) for have in range(layers) for k in range(size))
    if effort == INF:
        return None
    path, node, soc = [], n, k
    while True:
        prev, depart = came[have][node][soc]
        if prev < 0:
            return effort, path[::-1]
        arrived, fill, have = left[prev][have][int(depart)]
        path.append((prev, arrived, int(depart), fill))
        node, soc = prev, arrived
