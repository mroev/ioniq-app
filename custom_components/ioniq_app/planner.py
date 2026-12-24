"""Laderoutenplaner.

1. Direkte Route holen, Energie je Segment rechnen (Tempo, Temperatur, Wind, persönlicher Verbrauch).
2. Reicht der Akku bis zum Ziel mit der gewünschten Reserve, ist nichts zu tun.
3. Sonst Säulen entlang der Route holen und per dynamischer Programmierung über (Säule, Akkustand)
   die Stopps mit dem kleinsten Aufwand suchen: Fahrzeit, Umweg, Ladezeit nach Ladekurve, Kosten.
4. Die Route über die gewählten Säulen neu holen und jede Etappe mit den echten Werten nachrechnen.
   Reicht eine Etappe nicht, mit Aufschlag wiederholen.
"""

import datetime as dt
import math
import secrets
import time
from urllib.parse import urlencode
from zoneinfo import ZoneInfo

from . import energy
from .geo import at, dist, encode, interp, project, simplify
from .providers import ProviderError, Weather, headwind
from .store import tariff

TZ = ZoneInfo("Europe/Berlin")
WEIGHT = {"fast": 0.0, "balanced": 2.0, "cheap": 7.0}  # Minuten, die ein Euro wert ist
MAX_NODES = 56
CORRIDOR_M = 3000
WIDE_M = 12_000  # zweiter Versuch, wenn direkt an der Strecke nichts passt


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


def select(stations, route, settings, exclude, pin, limit=MAX_NODES, max_off=CORRIDOR_M * 1.5, min_kw=None):
    """Säulen auf die Route legen und auf die aussichtsreichen eindampfen."""
    plan = settings["plan"]
    line = simplify(route.points, 25)
    cum = [0.0]
    for a, b in zip(line, line[1:]):
        cum.append(cum[-1] + dist(a, b))
    scale = route.cum[-1] / cum[-1] if cum[-1] else 1.0
    avoid = [a.lower() for a in plan["avoid"] if a.strip()]
    prefer = [a.lower() for a in plan["prefer"] if a.strip()]
    nodes = []
    for s in stations:
        if s["id"] in exclude and s["id"] not in pin:
            continue
        name = (s["name"] + " " + s.get("title", "")).lower()
        if s["id"] not in pin and (any(a in name for a in avoid) or s["kw"] < (min_kw or plan["min_power_kw"])):
            continue
        along, off, _ = project((s["lat"], s["lon"]), line, cum)
        if off > max_off and s["id"] not in pin:
            continue
        if s.get("detour_s") is not None:
            one_way = max(10.0, s["detour_s"] / 2)
        else:
            one_way = 20.0 if off < 180 else 40 + off * 1.4 / 12.5
        nodes.append({**s, "s": along * scale, "off": off, "t": one_way / 60, "e_km": off * 1.4 / 1000,
                      "liked": any(p in name for p in prefer), "pinned": s["id"] in pin})
    nodes.sort(key=lambda n: n["s"])
    if len(nodes) <= limit:
        return nodes

    def rank(n):
        return (n["pinned"], n["liked"] * 3 + min(n["count"], 6) * 0.4 + min(n["kw"], 150) / 50 - n["t"] * 0.8)

    per_bin = max(1, limit // max(1, math.ceil(route.cum[-1] / 12_000)))
    bins = {}
    for n in nodes:
        bins.setdefault(int(n["s"] // 12_000), []).append(n)
    keep = [n for group in bins.values() for n in sorted(group, key=rank, reverse=True)[:per_bin]]
    keep += [n for n in nodes if n["pinned"] and n not in keep]
    return sorted(keep, key=lambda n: n["s"])


def optimise(nodes, need, minutes, soc0, veh, opts):
    """Dynamische Programmierung in Schritten von einem Prozentpunkt.

    need[i], minutes[i]: Prozent und Fahrminuten vom Start bis zur Höhe des Knotens i auf der Route,
    letzter Eintrag ist das Ziel. Rückgabe: [(Knoten, Ankunft, Abfahrt)] oder None.
    """
    n = len(nodes)
    inf = float("inf")
    size = 101
    arrive = [[inf] * size for _ in range(n + 1)]
    came = [[None] * size for _ in range(n + 1)]
    leave_from = [[None] * size for _ in range(n)]
    pins = [i for i, x in enumerate(nodes) if x["pinned"]]

    def relax(i, soc, cost, km_e, km_t):
        """Von Knoten i (-1 = Start) mit Akkustand soc zu allen späteren Knoten."""
        base_e = need[i] if i >= 0 else 0.0
        base_t = minutes[i] if i >= 0 else 0.0
        stop_at = next((p for p in pins if p > i), n)
        for j in range(i + 1, stop_at + 1):
            use = need[j] - base_e + km_e
            t = minutes[j] - base_t + km_t
            if j < n:
                use += nodes[j]["e_pct"]
                t += nodes[j]["t"]
                floor = opts["min_stop"]
            else:
                floor = opts["arrival"]
            left = soc - use
            if left < floor:
                if need[j] - base_e > soc:
                    break
                continue
            k = int(left)
            total = cost + t
            if total < arrive[j][k]:
                arrive[j][k] = total
                came[j][k] = (i, soc)

    relax(-1, soc0, 0.0, 0.0, 0.0)
    for i in range(n):
        node = nodes[i]
        table = node["table"]
        best, origin = inf, None
        for soc in range(size):
            # Abfahrt mit soc: billigste Ankunft mindestens 5 Punkte darunter.
            a = soc - 5
            if a >= 0 and arrive[i][a] < inf and arrive[i][a] - table[a] < best:
                best, origin = arrive[i][a] - table[a], a
            if origin is None or soc > opts["max_charge"]:
                continue
            cost = best + table[soc] + opts["overhead"] + node["penalty"]
            leave_from[i][soc] = origin
            relax(i, soc, cost, node["e_pct"], node["t"])
    k = min(range(size), key=lambda x: arrive[n][x])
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


class Planner:
    def __init__(self, store, providers, factor):
        self.store, self.providers, self.factor = store, providers, factor

    def vehicle(self, extra=1.0):
        return energy.Vehicle.from_settings(self.store.settings["car"], self.factor() * extra)

    async def plan(self, start, dest, soc, *, arrival_soc=None, exclude=(), pin=(), extra=1.0, weather=None, now=None):
        """start, dest: {lat, lon, name}. extra: Aufschlag auf den Verbrauch, etwa aus der laufenden Fahrt."""
        settings = self.store.settings
        p = settings["plan"]
        if not 1 <= soc <= 100:
            raise PlanError("Der Akkustand fehlt")
        a, b = (start["lat"], start["lon"]), (dest["lat"], dest["lon"])
        if dist(a, b) < 150:
            raise PlanError("Start und Ziel liegen am selben Ort")
        if dist(a, b) > 1_800_000:
            raise PlanError("Das Ziel ist zu weit weg")
        arrival = p["arrival_soc"] if arrival_soc is None else max(3, min(90, arrival_soc))
        now = time.time() if now is None else now
        exclude, pin = set(exclude), set(pin)
        try:
            route = await self.providers.route([a, b], p["cruise_kmh"])
            if weather is None:
                m = route.metres
                weather = await self.providers.weather([at(route.points, route.cum, m * f) for f in (0.1, 0.5, 0.9)])
        except ProviderError as e:
            raise PlanError(str(e)) from None
        veh = self.vehicle(extra)
        warnings = []
        if not weather.known:
            warnings.append("Wetter nicht verfügbar, gerechnet mit 10 °C ohne Wind")

        kwh = profile(route, veh, weather)
        direct = soc - kwh[-1] / veh.cap * 100
        if direct >= arrival and not pin:
            return self._result(start, dest, soc, arrival, [], route, kwh, veh, weather, now, warnings, "", []) | {"direct_soc": round(direct, 1)}

        day = dt.datetime.fromtimestamp(now, TZ).date().isoformat()
        chill = energy.battery_factor(weather.temp, p["precondition"])
        ctx = (a, b, route, kwh, veh, soc, arrival, p, settings, day, chill, weather)
        problem = None
        for corridor, floor_kw in ((CORRIDOR_M, p["min_power_kw"]), (WIDE_M, min(50, p["min_power_kw"]))):
            try:
                found, source = await self.providers.stations(route, corridor_m=corridor, min_kw=min(50, floor_kw))
            except ProviderError as e:
                raise PlanError(str(e)) from None
            nodes = select(found, route, settings, exclude, pin, max_off=corridor * 1.5, min_kw=floor_kw)
            best, relaxed = await self._stops(nodes, *ctx)
            if best:
                if corridor == WIDE_M:
                    warnings.append("Direkt an der Strecke passt nichts, deshalb auch Säulen weiter weg oder mit weniger Leistung")
                break
            problem = problem or self._why(nodes, soc, veh, kwh, route, p)
        else:
            raise PlanError(problem)
        if source == "Zwischenspeicher":
            warnings.append("Säulen aus dem Zwischenspeicher, die Quelle antwortet gerade nicht")
        picked, stops, full, full_kwh, fit = best
        if relaxed:
            warnings.append(f"Knapp: Mit {p['min_stop_soc']} % Reserve geht es nicht, geplant mit weniger")
        result = self._result(start, dest, soc, arrival, list(zip(stops, fit)), full, full_kwh, veh, weather, now, warnings, source, nodes)
        for s in result["stops"]:
            s["avail"] = await self.providers.availability(s)
        return result | {"direct_soc": round(direct, 1)}

    async def _stops(self, nodes, a, b, route, kwh, veh, soc, arrival, p, settings, day, chill, weather):
        """Beste Stopps suchen und auf der echten Route über die Säulen nachrechnen."""
        extra_t, safety, best, relaxed = {}, 1.0, None, False
        for _ in range(4):
            self._prepare(nodes, route, kwh, veh, settings, day, chill, extra_t, safety)
            picked, relaxed = self._search(nodes, route, kwh, veh, soc, arrival, p, safety)
            if picked is None:
                break
            stops = [nodes[i] for i, _, _ in picked]
            try:
                full = await self.providers.route([a] + [(s["lat"], s["lon"]) for s in stops] + [b], p["cruise_kmh"])
            except ProviderError as e:
                raise PlanError(str(e)) from None
            full_kwh = profile(full, veh, weather)
            fit = self._fit(picked, nodes, full, full_kwh, veh, soc, arrival, p, relaxed)
            # Umwege, die erst die echte Route zeigt (falsche Fahrtrichtung, lange Abfahrt).
            over = full.metres - route.metres - sum(2 * s["e_km"] * 1000 for s in stops)
            if fit is None:
                safety += 0.04
                continue
            if best is None or full.secs[-1] < best[2].secs[-1]:
                best = (picked, stops, full, full_kwh, fit)
            if over < 6000 or not stops:
                break
            for s in stops:
                if not s["pinned"]:
                    extra_t[s["id"]] = extra_t.get(s["id"], 0) + over / len(stops) / 1000 * 0.9
        return best, relaxed

    def _prepare(self, nodes, route, kwh, veh, settings, day, chill, extra_t, safety):
        w = WEIGHT[settings["plan"]["strategy"]]
        for n in nodes:
            ct, label, exact = tariff(settings, n["name"], day)
            n["ct"], n["ct_label"], n["ct_exact"] = ct, label, exact
            base = energy.charge_table(veh, n["kw"], chill)
            per_point = veh.cap / 100 / energy.DC_LOSS * ct / 100 * w
            n["table"] = [t + per_point * k for k, t in enumerate(base)]
            n["minutes"] = base
            n["e_pct"] = safety * n["e_km"] * 0.17 * veh.factor / veh.cap * 100
            n["penalty"] = {0: 2.0, 1: 5.0, 2: 1.5, 3: 0.8}.get(n["count"], 0.0) + extra_t.get(n["id"], 0.0) - (3.0 if n["liked"] else 0.0)
            if not n.get("kw_known", True):
                n["penalty"] += 6.0

    def _search(self, nodes, route, kwh, veh, soc, arrival, p, safety):
        need = [safety * interp(route.cum, kwh, n["s"]) / veh.cap * 100 for n in nodes] + [safety * kwh[-1] / veh.cap * 100]
        minutes = [interp(route.cum, route.secs, n["s"]) / 60 for n in nodes] + [route.secs[-1] / 60]
        opts = {"min_stop": p["min_stop_soc"], "arrival": arrival, "max_charge": p["max_charge_soc"], "overhead": p["overhead_min"]}
        picked = optimise(nodes, need, minutes, soc, veh, opts)
        if picked:
            return picked, False
        # Erst voller laden, dann knapper ankommen.
        for change in ({"max_charge": 100}, {"max_charge": 100, "min_stop": min(5, p["min_stop_soc"])},
                       {"max_charge": 100, "min_stop": min(3, p["min_stop_soc"]), "arrival": min(arrival, 8)}):
            picked = optimise(nodes, need, minutes, soc, veh, opts | change)
            if picked:
                return picked, "min_stop" in change
        return None, False

    @staticmethod
    def _fit(picked, nodes, full, full_kwh, veh, soc, arrival, p, relaxed):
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
            # Mehr als nötig lädt nur, wer an der nächsten Säule langsamer lädt. Beim letzten Stopp genau so viel wie nötig.
            if last:
                target = max(math.ceil(needed), math.ceil(level) + 3)
            out.append((level, float(min(100, target))))
            level = out[-1][1]
        return out

    @staticmethod
    def _why(nodes, soc, veh, kwh, route, p):
        reach = next((c for c, e in zip(route.cum, kwh) if e / veh.cap * 100 > soc - 3), route.metres) / 1000
        near = [n for n in nodes if n["s"] / 1000 < reach]
        if not nodes:
            return "Entlang der Route sind keine passenden Säulen bekannt. Mindestleistung in den Einstellungen senken"
        if not near:
            return f"Mit {soc:.0f} % kommst du rund {reach:.0f} km weit, die erste passende Säule liegt weiter weg. Vorher in der Nähe laden"
        return "Zwischen zwei Säulen reicht der Akku nicht. Mindestleistung senken oder Betreiber wieder zulassen"

    def _result(self, start, dest, soc, arrival, stops, route, kwh, veh, weather, now, warnings, source, nodes):
        p = self.store.settings["plan"]
        ends = [0] + route.legs
        legs, out_stops, clock, level = [], [], now, float(soc)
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
                table = s["minutes"]
                xs = list(range(101))
                mins = max(1.0, interp(xs, table, target) - interp(xs, table, max(0, level)))
                got = (target - level) / 100 * veh.cap
                paid = got / energy.DC_LOSS
                euro = paid * s["ct"] / 100
                out_stops.append({
                    "id": s["id"], "name": s["name"], "title": s.get("title", ""), "addr": s.get("addr", ""), "lat": s["lat"], "lon": s["lon"],
                    "kw": s["kw"], "count": s["count"], "s": route.cum[b], "soc0": level, "soc1": target, "min": mins, "kwh": paid, "cost": euro,
                    "ct": s["ct"], "ct_label": s["ct_label"], "ct_exact": s["ct_exact"], "hours": s.get("hours", ""), "avail_id": s.get("avail_id"),
                    "eta": clock, "leave": clock + (mins + p["overhead_min"]) * 60,
                    "alts": self._alternatives(s, nodes, stops)})
                clock += (mins + p["overhead_min"]) * 60
                charge_min += mins + p["overhead_min"]
                cost += euro
                exact = exact and s["ct_exact"]
                level = target
        drive = route.secs[-1] / 60
        km = route.metres / 1000
        plan = {
            "id": secrets.token_urlsafe(9), "ts": int(now), "from": start, "to": dest, "soc": round(float(soc), 1), "arrival_target": arrival,
            "arrival_soc": level, "km": km, "drive_min": drive, "charge_min": charge_min, "total_min": drive + charge_min, "eta": clock,
            "kwh": kwh[-1], "per100": kwh[-1] / km * 100, "cost": cost, "cost_exact": exact, "legs": legs, "stops": out_stops,
            "weather": {"temp": round(weather.temp, 1), "wind": round(weather.wind * 3.6), "rain": weather.rain, "known": weather.known},
            "factor": round(veh.factor, 3), "source": {"route": route.source, "stations": source, "delay_min": round(route.delay / 60)},
            "warnings": warnings + [n for n in self.providers.notes.values()], "gmaps": gmaps(out_stops, dest),
            "line": encode(simplify(route.points, 30)),
            "soc_line": self._soc_line(route, kwh, veh, soc, stops, ends),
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
        taken = {s["id"] for s, _ in stops}
        near = [n for n in nodes if n["id"] not in taken and abs(n["s"] - station["s"]) < 35_000]
        near.sort(key=lambda n: abs(n["s"] - station["s"]) / 4000 + n["penalty"] + n["t"])
        return [{"id": n["id"], "name": n["name"], "addr": n.get("addr", ""), "kw": n["kw"], "count": n["count"], "ct": n["ct"],
                 "ct_exact": n["ct_exact"], "delta_km": round((n["s"] - station["s"]) / 1000), "detour_min": round(n["t"] * 2)} for n in near[:5]]
