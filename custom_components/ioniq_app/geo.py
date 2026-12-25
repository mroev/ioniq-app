"""Geometrie auf Routenlinien. Punkte sind immer (lat, lon)."""

import math
from bisect import bisect_left, bisect_right

R = 6371008.8


def dist(a, b):
    """Luftlinie in Metern."""
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * R * math.asin(min(1.0, math.sqrt(h)))


def bearing(a, b):
    """Fahrtrichtung in Grad, 0 = Norden."""
    la1, la2 = math.radians(a[0]), math.radians(b[0])
    dlo = math.radians(b[1] - a[1])
    y = math.sin(dlo) * math.cos(la2)
    x = math.cos(la1) * math.sin(la2) - math.sin(la1) * math.cos(la2) * math.cos(dlo)
    return (math.degrees(math.atan2(y, x)) + 360) % 360


def decode(text, precision=5):
    """Google-Polyline in Punkte."""
    out, i, la, lo = [], 0, 0, 0
    scale = 10 ** precision
    while i < len(text):
        for axis in (0, 1):
            shift = value = 0
            while True:
                b = ord(text[i]) - 63
                i += 1
                value |= (b & 31) << shift
                shift += 5
                if b < 32:
                    break
            delta = ~(value >> 1) if value & 1 else value >> 1
            if axis == 0:
                la += delta
            else:
                lo += delta
        out.append((la / scale, lo / scale))
    return out


def encode(points, precision=5):
    out, pla, plo = [], 0, 0
    scale = 10 ** precision
    for la, lo in points:
        ila, ilo = round(la * scale), round(lo * scale)
        for d in (ila - pla, ilo - plo):
            d = ~(d << 1) if d < 0 else d << 1
            while d >= 32:
                out.append(chr((32 | (d & 31)) + 63))
                d >>= 5
            out.append(chr(d + 63))
        pla, plo = ila, ilo
    return "".join(out)


def cumulative(points):
    out = [0.0]
    for a, b in zip(points, points[1:]):
        out.append(out[-1] + dist(a, b))
    return out


def project(point, points, cum, lo=0, hi=None):
    """Nächster Punkt auf der Linie: (Meter ab Start, Abstand in Metern, Segment)."""
    hi = len(points) - 1 if hi is None else min(hi, len(points) - 1)
    lat0 = math.radians(point[0])
    kx, ky = 111320 * math.cos(lat0), 110574
    px, py = point[1] * kx, point[0] * ky
    best = (float("inf"), 0.0, lo)
    for i in range(max(0, lo), max(lo + 1, hi)):
        if i + 1 >= len(points):
            break
        ax, ay = points[i][1] * kx, points[i][0] * ky
        bx, by = points[i + 1][1] * kx, points[i + 1][0] * ky
        dx, dy = bx - ax, by - ay
        n = dx * dx + dy * dy
        t = 0.0 if n == 0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / n))
        d = math.hypot(px - ax - t * dx, py - ay - t * dy)
        if d < best[0]:
            best = (d, cum[i] + t * (cum[i + 1] - cum[i]), i)
    return best[1], best[0], best[2]


def at(points, cum, s):
    """Punkt nach s Metern."""
    if s <= 0:
        return points[0]
    if s >= cum[-1]:
        return points[-1]
    i = max(1, bisect_left(cum, s))
    span = cum[i] - cum[i - 1]
    t = 0 if span == 0 else (s - cum[i - 1]) / span
    a, b = points[i - 1], points[i]
    return (a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]))


def stretch(points, cum, a, b, gap=400):
    """Die Linie von Meter a bis Meter b, mit einem Punkt mindestens alle gap Meter."""
    marks, out = [a, *cum[bisect_right(cum, a):bisect_left(cum, b)], b], []
    for x, y in zip(marks, marks[1:]):
        n = max(1, math.ceil((y - x) / gap))
        out += [at(points, cum, x + (y - x) * k / n) for k in range(n)]
    return out + [at(points, cum, b)]


def course(points, cum, s, reach=80):
    """Fahrtrichtung auf der Linie bei Meter s."""
    s = min(s, cum[-1] - reach)
    return bearing(at(points, cum, s), at(points, cum, s + reach))


def interp(xs, ys, x):
    """Lineare Interpolation auf einer aufsteigenden Reihe."""
    if x <= xs[0]:
        return ys[0]
    if x >= xs[-1]:
        return ys[-1]
    i = max(1, bisect_left(xs, x))
    span = xs[i] - xs[i - 1]
    t = 0 if span == 0 else (x - xs[i - 1]) / span
    return ys[i - 1] + t * (ys[i] - ys[i - 1])


def simplify(points, tol_m):
    """Douglas-Peucker, iterativ."""
    if len(points) < 3:
        return list(points)
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        if b - a < 2:
            continue
        line, cum = [points[a], points[b]], [0.0, 1.0]
        worst, idx = 0.0, -1
        for i in range(a + 1, b):
            d = project(points[i], line, cum)[1]
            if d > worst:
                worst, idx = d, i
        if worst > tol_m:
            keep[idx] = True
            stack += [(a, idx), (idx, b)]
    return [p for p, k in zip(points, keep) if k]
