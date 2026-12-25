"""Externe Dienste: Route, Ladesäulen, Ortssuche, Wetter.

Ohne Schlüssel laufen OSRM, die offenen Säulendaten (opendata.py), Overpass (OpenStreetMap), Photon/Nominatim und Open-Meteo.
Mit TomTom-Schlüssel kommt der Verkehr dazu, dazu Säulen und Belegung dort, wo es keine offenen Daten gibt.
Fällt ein Dienst aus, geht es ohne ihn weiter.
"""

import asyncio
import datetime as dt
import json
import logging
import math
import re
import time
from collections import OrderedDict, deque
from dataclasses import dataclass, field, replace
from urllib.parse import quote
from zoneinfo import ZoneInfo

import aiohttp

from . import links, opendata
from .const import VERSION
from .geo import at, bearing, cumulative, decode, dist, interp, project, simplify, stretch

LOG = logging.getLogger("ioniq.providers")
OSRM = ("https://router.project-osrm.org/route/v1/driving/", "https://routing.openstreetmap.de/routed-car/route/v1/driving/")
# Der Hauptserver ist oft überlastet, deshalb springt nach ein paar Sekunden der nächste ein.
OVERPASS = ("https://overpass-api.de/api/interpreter", "https://overpass.openstreetmap.fr/api/interpreter",
            "https://overpass.private.coffee/api/interpreter")
HEDGE_S = 5
PHOTON = "https://photon.komoot.io/api/"
PHOTON_BACK = "https://photon.komoot.io/reverse"
NOMINATIM = "https://nominatim.openstreetmap.org/search"
METEO = "https://api.open-meteo.com/v1/forecast"
HEIGHTS = "https://api.open-meteo.com/v1/elevation"
TOMTOM = "https://api.tomtom.com"
FLOWING = 105   # km/h: So schnell läuft der Verkehr auf einer Autobahn ohne Limit, wenn dort Platz ist
SECTIONS = ("motorway", "speedLimit", "importantRoadStretch", "ferry", "tollVignette", "country")


class ProviderError(Exception):
    """Meldung, die der Nutzer lesen darf."""


@dataclass
class Route:
    points: list
    cum: list            # Meter ab Start je Punkt
    secs: list           # Sekunden ab Start je Punkt
    kmh: list            # Tempo je Segment, len(points) - 1
    legs: list           # Punktindex am Ende jeder Etappe
    source: str
    delay: int = 0       # Sekunden Stau
    highway: list = field(default_factory=list)
    flow: list = field(default_factory=list)   # Tempo je Segment, das der Dienst mit Verkehr annimmt
    limit: list = field(default_factory=list)  # erlaubtes Tempo je Segment. 0: kein Limit, None: unbekannt
    via: str = ""        # die Straßen, die den Weg ausmachen, etwa „A31“
    notes: tuple = ()    # Fähre, Vignette
    roads: tuple = ()    # die einzelnen Straßen: (Nummer, von Meter, bis Meter)
    cruise: float = 0.0
    jams: tuple = ()     # was gerade aufhält: (von Meter, bis Meter, Sekunden, Art)

    @property
    def metres(self):
        return self.cum[-1]

    def paced(self, cruise):
        """Dieselbe Strecke mit einem anderen Reisetempo."""
        if not self.flow or cruise == self.cruise:
            return self
        secs, kmh = [0.0], []
        for i, flow in enumerate(self.flow):
            mean, steady = pace(flow, self.highway[i], self.limit[i], cruise, self.source)
            kmh.append(max(5.0, steady))
            secs.append(secs[-1] + (self.cum[i + 1] - self.cum[i]) / (max(3.0, mean) / 3.6))
        return replace(self, secs=secs, kmh=kmh, cruise=cruise)


def pace(flow, highway, limit, cruise, source=""):
    """Tempo auf einem Segment: (Durchschnitt für die Zeit, gefahrenes Tempo für den Verbrauch)."""
    if not highway:
        return min(flow, cruise), min(flow, cruise)
    top = min(cruise, limit) if limit else cruise
    if source == "OSRM":  # kennt keinen Verkehr
        return top * 0.93, top * 0.97
    if limit == 0 and flow >= FLOWING:  # freie Fahrt: Hier zählt der eigene Fuß, nicht der Durchschnitt der anderen
        return top * 0.97, top
    return min(flow, top * 0.97 if not limit or cruise < limit else flow), min(flow * 1.03, top)


@dataclass
class Weather:
    temp: float = 10.0
    wind: float = 0.0
    wind_from: float = 0.0
    rain: bool = False
    known: bool = False


class Http:
    """Anfragen mit Kennung, Zeitgrenze und höchstens einer Anfrage je Sekunde und Dienst."""

    def __init__(self, session):
        self.session = session
        self.headers = {"User-Agent": f"IoniqApp/{VERSION} (Home Assistant, privat)"}
        self._last = {}
        self._locks = {}

    async def json(self, method, url, **kw):
        try:
            return json.loads(await self.raw(method, url, **kw))
        except ValueError:
            raise ProviderError(f"{url.split('/')[2]} liefert keine lesbare Antwort") from None

    async def follow(self, url):
        """Ziel einer Weiterleitung, ohne ihr zu folgen."""
        try:
            async with self.session.get(url, headers=self.headers, timeout=aiohttp.ClientTimeout(total=8), allow_redirects=False) as r:
                return r.headers.get("Location")
        except (aiohttp.ClientError, asyncio.TimeoutError, OSError) as e:
            raise ProviderError(f"{url.split('/')[2]} ist nicht erreichbar ({type(e).__name__})") from None

    async def raw(self, method, url, *, timeout=20, polite=0.0, limit=30_000_000, again=True, **kw):
        host = url.split("/")[2]
        if url.startswith(TOMTOM):  # kostenlos sind fünf Anfragen je Sekunde
            polite = 0.25
        if polite:
            lock = self._locks.setdefault(host, asyncio.Lock())
            async with lock:
                wait = self._last.get(host, 0) + polite - time.monotonic()
                if wait > 0:
                    await asyncio.sleep(wait)
                self._last[host] = time.monotonic()
        try:
            async with self.session.request(method, url, headers=self.headers, timeout=aiohttp.ClientTimeout(total=timeout), **kw) as r:
                if r.status == 429 and again:  # zu viele Anfragen je Sekunde: kurz warten, dann ein zweiter Versuch
                    await asyncio.sleep(1.2)
                    return await self.raw(method, url, timeout=timeout, polite=polite, limit=limit, again=False, **kw)
                if r.status != 200:
                    raise ProviderError(f"{host} antwortet mit Status {r.status}")
                # content.read(n) liefert nur, was schon da ist. Große Antworten kommen in Stücken
                raw = bytearray()
                async for chunk in r.content.iter_chunked(65536):
                    raw += chunk
                    if len(raw) > limit:
                        raise ProviderError(f"{host} schickt zu viele Daten")
                return bytes(raw)
        except (aiohttp.ClientError, asyncio.TimeoutError, OSError) as e:
            raise ProviderError(f"{host} ist nicht erreichbar ({type(e).__name__})") from None


def read(parse, data, *rest):
    """Fremde Antwort auswerten. Passt sie nicht zum erwarteten Aufbau, gilt der Dienst als ausgefallen."""
    try:
        return parse(data, *rest)
    except (KeyError, IndexError, TypeError, ValueError, AttributeError, ZeroDivisionError) as e:
        LOG.info("%s: %s %s", getattr(parse, "__name__", "Antwort"), type(e).__name__, e)
        raise ProviderError("Der Dienst liefert keine lesbare Antwort") from None


# ---------- Route ----------

def _build(points, flow, highway, limit, leg_ends, source, cruise, delay=0, roads=(), notes=(), jams=()):
    """Strecke aus Punkten und Tempo je Segment."""
    raw = Route(points, cumulative(points), [], [], leg_ends, source, delay, highway, flow, limit, road_names([(n, b - a) for n, a, b in roads]), tuple(notes), tuple(roads), jams=tuple(jams))
    return raw.paced(cruise)


def road_names(parts):
    """Die Straßen, die den Weg ausmachen, in Fahrtrichtung. parts: [(Nummer, Meter)]."""
    metres, order = {}, []
    for number, m in parts:
        number = re.sub(r"\s+", "", str(number or "")).upper()
        if not re.fullmatch(r"[A-Z]{1,2}\d{1,4}[A-Z]?", number) or number.startswith("E"):
            continue
        if number not in metres:
            order.append(number)
        metres[number] = metres.get(number, 0) + m
    if not metres:
        return ""
    ways = {n: m for n, m in metres.items() if n[0] == "A"}
    pool = ways if ways and sum(ways.values()) > 0.2 * sum(m for _, m in parts) else metres
    most = max(pool.values())
    top = sorted((n for n, m in pool.items() if m >= 0.25 * most), key=lambda n: -pool[n])[:2]
    return ", ".join(n for n in order if n in top)


def parse_osrm(data, cruise):
    """OSRM rechnet mit 80 % des Tempolimits. Auf der Autobahn zählt deshalb das eigene Reisetempo."""
    return parse_osrm_all(data, cruise)[0]


def parse_osrm_all(data, cruise):
    if data.get("code") != "Ok" or not data.get("routes"):
        raise ProviderError("Keine Route gefunden")
    return [_osrm_route(r, cruise) for r in data["routes"]]


def _osrm_route(route, cruise):
    points = decode(route["geometry"], 6)
    dists, speeds, ends, refs, at_m = [], [], [], [], 0.0
    for leg in route["legs"]:
        a = leg["annotation"]
        dists += a["distance"]
        speeds += a["speed"]
        ends.append(len(dists))
        for step in leg.get("steps") or []:
            metres = step.get("distance") or 0
            refs.append((str(step.get("ref") or "").split(";")[0], at_m, at_m + metres))
            at_m += metres
    if len(dists) != len(points) - 1:
        raise ProviderError("Route ist unvollständig")
    flow, highway, limit = [], [], []
    for v in speeds:
        top = v * 3.6 / 0.8
        fast = top >= 108
        flow.append(v * 3.6)
        highway.append(fast)
        limit.append(0 if top >= 138 else round(top) if fast else None)
    return _build(points, flow, highway, limit, ends, "OSRM", cruise, roads=refs)


def parse_tomtom_route(data, cruise):
    """TomTom liefert je Punkt die Fahrzeit mit Verkehr."""
    return parse_tomtom_all(data, cruise)[0]


def parse_tomtom_all(data, cruise):
    if not data.get("routes"):
        raise ProviderError("TomTom hat keine Route gefunden")
    return [_tomtom_route(r, cruise) for r in data["routes"]]


def _text(x):
    return x.get("text") or "" if isinstance(x, dict) else str(x or "")


def _tomtom_route(route, cruise):
    points, ends = [], []
    for leg in route["legs"]:
        part = [(p["latitude"], p["longitude"]) for p in leg["points"]]
        if points and part and points[-1] == part[0]:
            part = part[1:]
        points += part
        ends.append(len(points) - 1)
    if len(points) < 2:
        raise ProviderError("TomTom-Route ist leer")
    cum, n = cumulative(points), len(points) - 1
    total_s = route["summary"]["travelTimeInSeconds"]
    prog = [p for p in route.get("progress") or [] if "travelTimeInSeconds" in p]
    if len(prog) >= 2:
        xs, ys, last = [], [], -1.0
        for p in prog:
            i = min(int(p["pointIndex"]), n)
            if cum[i] > last:
                xs.append(cum[i]); ys.append(float(p["travelTimeInSeconds"])); last = cum[i]
    else:
        xs, ys = [0.0, cum[-1]], [0.0, float(total_s)]
    flow = []
    for i in range(n):
        s = max(0.0, interp(xs, ys, cum[i + 1]) - interp(xs, ys, cum[i]))
        flow.append((cum[i + 1] - cum[i]) / s * 3.6 if s > 0 else 50.0)

    parts = {}
    for x in route.get("sections") or []:
        parts.setdefault(str(x.get("sectionType", "")).upper(), []).append((max(0, int(x.get("startPointIndex") or 0)), min(n, int(x.get("endPointIndex") or 0)), x))

    def spread(kind, value, base):
        out = [base] * n
        for lo, hi, x in parts.get(kind, ()):
            out[lo:hi] = [value(x)] * (hi - lo)
        return out

    highway = spread("MOTORWAY", lambda x: True, False) if "MOTORWAY" in parts else [v > 92 for v in flow]
    limit = [None] * n
    if "SPEED_LIMIT" in parts:
        german = spread("COUNTRY", lambda x: x.get("countryCodeISO3") == "DEU", False)
        limit = spread("SPEED_LIMIT", lambda x: x.get("maxSpeedLimitInKmh") or 0, 0)
        # Wo TomTom nichts sagt, gilt auf deutschen Autobahnen kein Limit. Anderswo fehlt einfach die Angabe
        limit = [v or (0 if de and fast else None) for v, de, fast in zip(limit, german, highway)]
    roads = []
    for lo, hi, x in parts.get("IMPORTANT_ROAD_STRETCH", ()):
        numbers = [_text(r) for r in x.get("roadNumbers") or []]
        number = next((r for r in numbers if not r.upper().startswith("E")), "")
        if number.isdigit():
            number = ("A" if sum(highway[lo:hi]) * 2 > hi - lo else "B") + number
        roads.append((number, cum[lo], cum[hi]))
    notes = (["Fähre"] if "FERRY" in parts else []) + (["Vignette"] if "TOLL_VIGNETTE" in parts else [])
    jams = [(cum[lo], cum[hi], float(x.get("delayInSeconds") or 0), str(x.get("simpleCategory") or "")) for lo, hi, x in parts.get("TRAFFIC", ()) if hi > lo]
    return _build(points, flow, highway, limit, ends, "TomTom", cruise, int(route["summary"].get("trafficDelayInSeconds") or 0), roads, notes, jams)


class Providers:
    def __init__(self, http, store, open_=None):
        self.http, self.store, self.open = http, store, open_
        self.notes = {}
        self.trails = deque(maxlen=12)  # TomTom-Säulen der letzten Strecken
        self.rich = True  # TomTom nimmt die Zusatzangaben zu Tempolimit und Straßen an
        self._ground = OrderedDict()  # Höhe je Rasterpunkt
        self._nearby = OrderedDict()  # was es rund um eine Säule gibt

    @property
    def key(self):
        return self.store.settings["tomtom_key"]

    async def route(self, points, cruise, free=False, depart=None):
        """points: Start, Zwischenstopps, Ziel. free=True lässt TomTom aus. depart: Abfahrt später, als Zeitstempel."""
        return (await self.routes(points, cruise, free=free, depart=depart))[0]

    async def routes(self, points, cruise, free=False, depart=None, more=0, avoid=(), heading=None):
        """Wie route, dazu bis zu more andere Wege, die schnellste Strecke zuerst. avoid: etwa ("motorways",), das kann nur TomTom.

        heading: Fahrtrichtung am Start in Grad. Auf der Autobahn liegt die Gegenfahrbahn nur ein paar Meter daneben, ohne Richtung beginnt die Strecke sonst dort."""
        more = more if len(points) == 2 else 0
        if self.key and not free:
            try:
                found = await self._tomtom_routes(points, cruise, depart, more, avoid, heading)
                self.notes.pop("tomtom", None)
                return found
            except ProviderError as e:
                LOG.warning("TomTom-Route: %s", e)
                if avoid:
                    return []
                self.notes["tomtom"] = "TomTom antwortet nicht, Route ohne Verkehr"
        if avoid:
            return []
        path = ";".join(f"{b:.6f},{a:.6f}" for a, b in points)
        error = None
        for k, base in enumerate(OSRM):
            params = {"overview": "full", "geometries": "polyline6", "annotations": "distance,duration,speed", "steps": "true", "alternatives": str(more) if more else "false"}
            if heading is not None and not k:  # passt keine Straße dazu, versucht es der zweite Dienst ohne Richtung
                params["bearings"] = f"{round(heading) % 360},60" + ";" * (len(points) - 1)
            try:
                data = await self.http.json("GET", base + path, polite=1.1, params=params)
                return read(parse_osrm_all, data, cruise)
            except ProviderError as e:
                error = e
        raise ProviderError(str(error or "Der Routendienst antwortet nicht"))

    async def _tomtom_routes(self, points, cruise, depart=None, more=0, avoid=(), heading=None):
        path = ":".join(f"{a:.6f},{b:.6f}" for a, b in points)
        params = [("key", self.key), ("traffic", "true"), ("travelMode", "car"), ("routeType", "fastest"),
                  ("extendedRouteRepresentation", "distance"), ("extendedRouteRepresentation", "travelTime"),
                  ("vehicleMaxSpeed", str(max(130, int(cruise) + 10)))]
        if depart:
            params.append(("departAt", _utc(depart)))
        if heading is not None:
            params.append(("vehicleHeading", str(round(heading) % 360)))
        params += [("avoid", x) for x in avoid]
        url = f"{TOMTOM}/routing/1/calculateRoute/{path}/json"
        if self.rich:
            try:
                extra = [("sectionType", k) for k in SECTIONS] + ([("maxAlternatives", str(more))] if more else [])
                return read(parse_tomtom_all, await self.http.json("GET", url, params=params + extra), cruise)
            except ProviderError as e:
                if "Status 400" not in str(e):
                    raise
                LOG.info("TomTom lehnt die Anfrage mit Zusatzangaben ab: %s", e)
        found = read(parse_tomtom_all, await self.http.json("GET", url, params=params), cruise)
        self.rich = False  # ohne Zusatzangaben geht es: also künftig ohne Tempolimits und andere Wege. Liegt es am Ziel, kommt es nicht bis hier
        return found

    async def live(self, points, cruise, after=0):
        """Die Strecke, auf der das Auto gerade fährt, mit dem Verkehr von jetzt, dazu eine bessere, wenn TomTom eine kennt: (Route, Route oder None).

        points liegen so dicht, dass TomTom genau diese Straßen trifft. after: So viele Meter bleibt die bessere noch auf der alten, damit vor dem Abbiegen Zeit ist.
        None: kein TomTom oder keine brauchbare Antwort."""
        if not self.key or len(points) < 2:
            return None
        ends = ":".join(f"{a:.6f},{b:.6f}" for a, b in (points[0], points[-1]))
        params = [("key", self.key), ("traffic", "true"), ("travelMode", "car"), ("routeType", "fastest"), ("extendedRouteRepresentation", "distance"), ("extendedRouteRepresentation", "travelTime"),
                  ("vehicleMaxSpeed", str(max(130, int(cruise) + 10))), ("maxAlternatives", "1"), ("alternativeType", "betterRoute"), ("minDeviationDistance", str(int(after)))]
        params += [("sectionType", k) for k in (*SECTIONS, "traffic")]
        body = {"supportingPoints": [{"latitude": round(a, 6), "longitude": round(b, 6)} for a, b in points]}
        try:
            found = read(parse_tomtom_all, await self.http.json("POST", f"{TOMTOM}/routing/1/calculateRoute/{ends}/json", params=params, json=body, timeout=15), cruise)
        except ProviderError as e:
            LOG.info("Verkehr auf der Strecke: %s", e)
            return None
        return found[0], found[1] if len(found) > 1 else None

    async def travel(self, points, cruise, departs):
        """Fahrzeit und Stau zu verschiedenen Abfahrten: [(Sekunden, Sekunden Stau) oder None]. Ohne TomTom leer."""
        if not self.key:
            return []
        path = ":".join(f"{a:.6f},{b:.6f}" for a, b in points)

        async def one(depart):
            params = {"key": self.key, "traffic": "true", "travelMode": "car", "routeType": "fastest", "routeRepresentation": "summaryOnly", "vehicleMaxSpeed": max(130, int(cruise) + 10)}
            if depart > time.time() + 120:
                params["departAt"] = _utc(depart)
            try:
                return read(parse_summary, await self.http.json("GET", f"{TOMTOM}/routing/1/calculateRoute/{path}/json", params=params, timeout=12))
            except ProviderError:
                return None

        return await asyncio.gather(*(one(d) for d in departs))

    # ---------- Ladesäulen ----------

    async def stations(self, route, corridor_m=3000, min_kw=50, fresh=1200, light=False):
        """Säulen mit CCS entlang der Route. Rückgabe: (Liste, Quelle). light: ohne die langsamen Quellen, wo die offenen Daten reichen.

        Zuerst zählen die offenen Daten: Dort melden die Betreiber selbst, mit Preis und Belegung. TomTom und OpenStreetMap
        ergänzen, was dort fehlt, und springen in den übrigen Ländern ein."""
        near = asyncio.create_task(self.open.along(route.points, route.cum, corridor_m, fresh)) if self.open else None
        if light and near:
            try:
                sites, share = await near
                found = [self._site(s) for s in sites if not s["ac"] and s["kw"] >= min_kw]
                if found and share > 0.9:
                    return join(found, [s for s in self.cached(route, corridor_m) if s["kw"] >= min_kw]), "offene Daten"
            except Exception as e:  # noqa: BLE001 - dann eben über den langen Weg
                LOG.info("Offene Säulendaten: %s", e)
            near = asyncio.create_task(self.open.along(route.points, route.cum, corridor_m, fresh))
        free = asyncio.create_task(self._overpass(route, corridor_m))
        paid = asyncio.create_task(self._tomtom_stations(route, min_kw, 480 if corridor_m <= 5000 else 1500)) if self.key else None
        found, used, share = [], [], 0.0
        try:
            if near:
                try:
                    sites, share = await near
                    found = [self._site(s) for s in sites if not s["ac"] and s["kw"] >= min_kw]
                    if found:
                        used.append("offene Daten")
                except Exception as e:  # noqa: BLE001 - die anderen Quellen reichen für einen Plan
                    LOG.warning("Offene Säulendaten: %s", e)
            if paid:
                try:
                    extra = await paid
                    self._remember(extra)
                    found = join(found, extra)
                    if extra:
                        used.append("TomTom")
                except ProviderError as e:
                    LOG.warning("TomTom-Säulen: %s", e)
            try:
                # Overpass ist oft langsam. Sind schon genug Säulen da, gibt es nur eine kurze Frist
                extra = await asyncio.wait_for(asyncio.shield(free), 1.5 if share > 0.9 else 8 if found else 40)
                self._remember(extra)
                found = join(found, [s for s in extra if s["kw"] >= min_kw])
                used.append("OpenStreetMap")
            except (ProviderError, TimeoutError) as e:
                if not found or share < 0.9:
                    LOG.warning("Overpass: %s", str(e) or "zu langsam")
                free.add_done_callback(self._late)
                known = [s for s in self.cached(route, corridor_m) if s["kw"] >= min_kw]
                if not found and known:
                    used.append("Zwischenspeicher")
                found = join(found, known)
        finally:
            for task in (near, paid):
                if task and not task.done():
                    task.cancel()
        if not found:
            raise ProviderError("Die Ladesäulen lassen sich gerade nicht laden")
        return found, ", ".join(used) or "Zwischenspeicher"

    def _late(self, task):
        """Kommt die Antwort von OpenStreetMap erst später, hilft sie beim nächsten Plan."""
        if not task.cancelled() and task.exception() is None:
            self._remember(task.result())

    def _site(self, s):
        """Säule aus den offenen Daten in der Form, die der Planer kennt."""
        return s | {"kw_known": True, "hours": "", "tar": self.open.prices(s)}

    async def near(self, lat, lon, radius_m, fresh=1200, budget=8.0):
        """Alle Säulen im Umkreis, auch langsame. Rückgabe: (Liste, vollständig)."""
        found, share = [], 0.0
        if self.open:
            sites, share = await self.open.area(sorted(opendata.around(lat, lon, radius_m)), fresh, budget)
            found = [self._site(s) for s in sites]
        if share < 0.5:  # anderes Land oder keine Antwort
            try:
                query = f'[out:json][timeout:20];nwr["amenity"="charging_station"]["socket:type2_combo"](around:{int(radius_m)},{lat:.4f},{lon:.4f});out center tags;'
                extra = read(parse_overpass, await self._first(query))
                self._remember(extra)
            except ProviderError:
                dy, dx = radius_m / 111_000, radius_m / 111_000 / math.cos(math.radians(lat))
                extra = [json.loads(r["data"]) for r in self.store.rows("SELECT data FROM stations WHERE lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?", (lat - dy, lat + dy, lon - dx, lon + dx))]
            found = join(found, extra)
        return [s | {"m": round(m)} for s in found if (m := dist((lat, lon), (s["lat"], s["lon"]))) <= radius_m], share >= 0.99

    async def _tomtom_stations(self, route, min_kw, max_detour=480):
        """Die Suche liefert höchstens 20 Treffer, deshalb stückweise. Ohne categorySet: Mit 7309 kommt hier immer eine leere Liste."""
        pieces = max(1, min(8, math.ceil(route.metres / 60_000)))
        out, marks = {}, [at(route.points, route.cum, route.metres * k / 12) for k in range(13)]
        # Dieselbe Strecke mit anderem Filter oder Akkustand: Die Säulen am Weg sind noch bekannt
        for ts, kind, old, found in self.trails:
            if time.time() - ts < 3600 and kind == (min_kw, max_detour) and all(dist(a, b) < 1500 for a, b in zip(marks, old)):
                return [dict(s) for s in found]

        async def piece(k):
            lo, hi = route.metres * k / pieces, route.metres * (k + 1) / pieces
            line = [at(route.points, route.cum, lo)] + [p for p, c in zip(route.points, route.cum) if lo < c < hi]
            line.append(at(route.points, route.cum, hi))
            line = simplify(line, 40)
            data = await self.http.json("POST", f"{TOMTOM}/search/2/searchAlongRoute/electric%20vehicle%20station.json", params={
                "key": self.key, "maxDetourTime": max_detour, "connectorSet": "IEC62196Type2CCS", "minPowerKW": min_kw, "limit": 20, "language": "de-DE"},
                json={"route": {"points": [{"lat": a, "lon": b} for a, b in line]}})
            return read(lambda d: [r for r in d.get("results") or [] if isinstance(r, dict)], data)

        for part in await asyncio.gather(*(piece(k) for k in range(pieces))):
            for r in part:
                s = parse_tomtom_station(r)
                if s:
                    out[s["id"]] = s
        self.trails.append((time.time(), (min_kw, max_detour), marks, list(out.values())))
        return [dict(s) for s in out.values()]

    async def _overpass(self, route, corridor_m):
        line = simplify(route.points, 250)
        while len(line) > 220:
            line = simplify(line, 250 * (len(line) / 200))
        around = ",".join(f"{a:.4f},{b:.4f}" for a, b in line)
        query = (f'[out:json][timeout:25];nwr["amenity"="charging_station"]["socket:type2_combo"]'
                 f'(around:{int(corridor_m)},{around});out center tags;')
        return read(parse_overpass, await self._first(query))

    async def overpass(self, query):
        """Freie Abfrage an OpenStreetMap."""
        return await self._first(query)

    async def _first(self, query):
        """Nacheinander gestartet, die erste brauchbare Antwort zählt."""

        async def ask(url, delay):
            await asyncio.sleep(delay)
            return await self.http.json("POST", url, data={"data": query}, timeout=30)

        tasks = [asyncio.create_task(ask(url, k * HEDGE_S)) for k, url in enumerate(OVERPASS)]
        error = ProviderError("Die Ladesäulen lassen sich gerade nicht laden")
        try:
            for done in asyncio.as_completed(tasks):
                try:
                    data = await done
                    if isinstance(data, dict) and (data.get("elements") or not data.get("remark")):
                        return data
                except ProviderError as e:
                    error = e
            raise error
        finally:
            for t in tasks:
                t.cancel()

    def _remember(self, found):
        now = int(time.time())
        for s in found:
            keep = {k: v for k, v in s.items() if k not in ("detour_s", "detour_m")}
            self.store.run("INSERT INTO stations VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET lat=excluded.lat, "
                           "lon=excluded.lon, data=excluded.data, seen=excluded.seen",
                           (s["id"], s["lat"], s["lon"], json.dumps(keep, ensure_ascii=False), now))

    def cached(self, route, corridor_m):
        lats, lons = [p[0] for p in route.points], [p[1] for p in route.points]
        rows = self.store.rows("SELECT data FROM stations WHERE lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?",
                               (min(lats) - 0.05, max(lats) + 0.05, min(lons) - 0.08, max(lons) + 0.08))
        line = simplify(route.points, 60)
        cum = cumulative(line)
        out = []
        for row in rows:
            s = json.loads(row["data"])
            if project((s["lat"], s["lon"]), line, cum)[1] <= corridor_m:
                out.append(s)
        return out

    def nearest_known(self, lat, lon, within_m=200, dc=True):
        """Säule, an der das Auto gerade steht. Fragt nur, was schon gespeichert ist."""
        rows = self.store.rows("SELECT data FROM stations WHERE lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?",
                               (lat - 0.004, lat + 0.004, lon - 0.006, lon + 0.006))
        known = [self._site(s) for s in self.open.stored(lat, lon, within_m)] if self.open else []
        near = [(bool(s.get("ac")) == dc, dist((lat, lon), (s["lat"], s["lon"])), s) for s in known + [json.loads(row["data"]) for row in rows]]
        return min((x for x in near if x[1] <= within_m), key=lambda x: x[:2], default=(0, 0, None))[2]

    def learn(self, lat, lon):
        """Umgebung im Hintergrund laden, damit eine Ladung unterwegs Namen und Preis bekommt."""
        if self.open:
            self.open.fetch_later(lat, lon)

    async def availability(self, station):
        """Belegung vom Betreiber oder über TomTom. None, wenn unbekannt."""
        if station.get("src") == "open" and self.open:
            try:
                now = await self.open.look(station)
                if now and opendata.avail(now):
                    return opendata.avail(now)
            except ProviderError as e:
                LOG.info("Belegung: %s", e)
        ref = station.get("avail_id")
        if not (self.key and ref):
            return None
        try:
            data = await self.http.json("GET", f"{TOMTOM}/search/2/chargingAvailability.json", timeout=10, params={
                "key": self.key, "chargingAvailability": ref, "connectorSet": "IEC62196Type2CCS"})
            return read(parse_availability, data)
        except ProviderError:
            return None

    # ---------- Orte ----------

    async def search(self, text, near=None, free=False):
        text = text.strip()[:2000]
        if len(text) < 2:
            return []
        got = links.read(text) or (await self._unfold(text) if links.link(text) else None)
        if got and "lat" in got:
            name = got["name"] or await self.reverse(got["lat"], got["lon"]) or "Punkt auf der Karte"
            return [{"name": name, "sub": f"{got['lat']:.5f}, {got['lon']:.5f}", "lat": got["lat"], "lon": got["lon"], "town": False}]
        if links.link(text) and not got:
            raise ProviderError("Mit diesem Link geht es nicht. Kopiere in Google Maps die Adresse")
        text = (got["name"] if got else text)[:120]
        if self.key and not free:
            try:
                params = {"key": self.key, "limit": 6, "countrySet": "DE,NL,BE,LU,DK,AT,CH,FR,PL,CZ", "language": "de-DE", "typeahead": "true"}
                if near:
                    params |= {"lat": near[0], "lon": near[1]}
                data = await self.http.json("GET", f"{TOMTOM}/search/2/search/{quote(text, safe='')}.json", params=params, timeout=10)
                found = read(parse_tomtom_places, data)
                if found:
                    return found
            except ProviderError as e:
                LOG.warning("TomTom-Suche: %s", e)
        try:
            params = {"q": text, "lang": "de", "limit": 6}
            if near:
                params |= {"lat": near[0], "lon": near[1]}
            found = read(parse_photon, await self.http.json("GET", PHOTON, params=params, timeout=10, polite=0.3))
            if found:
                return found
        except ProviderError as e:
            LOG.warning("Photon: %s", e)
        data = await self.http.json("GET", NOMINATIM, timeout=10, polite=1.1, params={
            "q": text, "format": "jsonv2", "limit": 6, "accept-language": "de"})
        return read(parse_nominatim, data)

    async def _unfold(self, text):
        """Kurzlink von Google Maps: Wohin er führt, steht in der ersten Antwort."""
        url = links.link(text)
        for _ in range(3):
            if not links.is_short(url):
                break
            url = await self.http.follow(url)
            if not links.link(url or ""):  # nur Kartendienste, nichts anderes abrufen
                return None
        return links.read(url)

    async def reverse(self, lat, lon):
        """Straße und Ort zu einer Position. Leer: dort ist nichts, None: Es antwortet niemand."""
        if self.key:
            try:
                got = await self.http.json("GET", f"{TOMTOM}/search/2/reverseGeocode/{lat:.5f},{lon:.5f}.json", timeout=10, params={"key": self.key, "language": "de-DE"})
                a = read(lambda d: (d.get("addresses") or [{}])[0].get("address") or {}, got)
                name = ", ".join(x for x in (a.get("streetName"), a.get("municipality")) if x)
                if name:
                    return name[:80]
            except ProviderError as e:
                LOG.info("TomTom-Adresse: %s", e)
        try:
            got = await self.http.json("GET", PHOTON_BACK, timeout=10, polite=0.3, params={"lat": f"{lat:.5f}", "lon": f"{lon:.5f}", "lang": "de"})
            p = read(lambda d: (d.get("features") or [{}])[0].get("properties") or {}, got)
            return ", ".join(x for x in (p.get("street") or p.get("name"), p.get("city") or p.get("county")) if x)[:80]
        except ProviderError as e:
            LOG.info("Photon-Adresse: %s", e)
            return None

    # ---------- Wetter ----------

    async def weather(self, points, when=None):
        """Mittel aus drei Punkten der Strecke. Fällt es aus, gelten 10 °C ohne Wind."""
        fields = "temperature_2m,wind_speed_10m,wind_direction_10m,precipitation"
        params = {"latitude": ",".join(f"{p[0]:.3f}" for p in points), "longitude": ",".join(f"{p[1]:.3f}" for p in points), "wind_speed_unit": "ms"}
        if when:
            hour = time.strftime("%Y-%m-%dT%H:00", time.gmtime(when + 1800))
            params |= {"hourly": fields, "start_hour": hour, "end_hour": hour}
        else:
            params["current"] = fields
        try:
            return read(parse_meteo, await self.http.json("GET", METEO, timeout=8, params=params))
        except ProviderError as e:
            LOG.warning("Wetter: %s", e)
            return Weather()

    async def skies(self, points, times):
        """Wetter an jedem Punkt zu der Zeit, zu der das Auto dort ist. Fällt es aus, gelten 10 °C ohne Wind."""
        first, last = min(times), max(times)
        hour = lambda t: time.strftime("%Y-%m-%dT%H:00", time.gmtime(t))
        params = {"latitude": ",".join(f"{p[0]:.3f}" for p in points), "longitude": ",".join(f"{p[1]:.3f}" for p in points), "wind_speed_unit": "ms",
                  "hourly": "temperature_2m,wind_speed_10m,wind_direction_10m,precipitation", "start_hour": hour(first), "end_hour": hour(last + 3600)}
        try:
            data = await self.http.json("GET", METEO, timeout=8, params=params)
            return read(parse_skies, data, times, first - first % 3600)
        except ProviderError as e:
            LOG.warning("Wetter: %s", e)
            return [Weather() for _ in points]

    async def heights(self, points):
        """Höhe über dem Meer je Punkt. Leer, wenn der Dienst ausfällt: Dann rechnet der Planer eben."""
        keys = [(round(a, 3), round(b, 3)) for a, b in points]
        missing = list(dict.fromkeys(k for k in keys if k not in self._ground))

        async def piece(part):
            got = await self.http.json("GET", HEIGHTS, timeout=8, params={"latitude": ",".join(str(a) for a, _ in part), "longitude": ",".join(str(b) for _, b in part)})
            self._ground.update(read(lambda d: {k: float(h) for k, h in zip(part, d["elevation"], strict=True)}, got))

        try:
            await asyncio.gather(*(piece(missing[i:i + 100]) for i in range(0, len(missing), 100)))
            out = [self._ground[k] for k in keys]
        except (ProviderError, KeyError) as e:
            LOG.warning("Höhen: %s", e)
            return []
        while len(self._ground) > 30_000:
            self._ground.popitem(last=False)
        return out

    async def nearby(self, lat, lon, when=None, radius_m=400):
        """Essen, Einkauf und WC rund um eine Säule: [{name, kind, m, open}], das Nächste zuerst. open: None, wenn unbekannt."""
        key = (round(lat, 4), round(lon, 4))
        got = self._nearby.get(key)
        if not got or time.time() - got[0] > 5 * 86400:
            found = None
            if self.key:
                try:
                    found = read(parse_nearby, await self.http.json("GET", f"{TOMTOM}/search/2/nearbySearch/.json", timeout=10, params={
                        "key": self.key, "lat": f"{lat:.5f}", "lon": f"{lon:.5f}", "radius": radius_m, "limit": 100, "language": "de-DE", "openingHours": "nextSevenDays"}))
                except ProviderError as e:
                    LOG.info("Umgebung: %s", e)
            if found is None:
                around = f"(around:{radius_m},{lat:.5f},{lon:.5f})"
                query = f'[out:json][timeout:15];(nwr["amenity"~"^(restaurant|fast_food|cafe|toilets|ice_cream)$"]{around};nwr["shop"~"^(supermarket|bakery|convenience|kiosk)$"]{around};);out center tags 60;'
                found = read(parse_nearby_osm, await self._first(query), lat, lon)
            got = self._nearby[key] = (time.time(), found)
            while len(self._nearby) > 300:
                self._nearby.popitem(last=False)
        return [{"name": x["name"], "kind": x["kind"], "m": x["m"], "open": _open_at(x["hours"], when)} for x in got[1]]

    async def check(self):
        """Selbsttest für Installation und Einstellungen."""
        a, b = (52.3765, 9.7410), (52.3730, 9.9770)  # Hannover - Lehrte
        result = []

        async def step(name, job):
            try:
                result.append({"name": name, "ok": True, "text": await job()})
            except Exception as e:  # noqa: BLE001 - jede Ursache soll sichtbar sein
                result.append({"name": name, "ok": False, "text": str(e) or type(e).__name__})

        state = {}

        async def free_route():
            state["r"] = await self.route([a, b], 120, free=True)
            return f"{state['r'].metres / 1000:.1f} km"

        async def free_stations():
            return f"{len(await self._overpass(state['r'], 3000))} Standorte"

        async def places():
            return ", ".join(p["name"] for p in (await self.search("Hannover", a, free=True))[:2]) or "nichts gefunden"

        async def weather():
            w = await self.weather([a])
            if not w.known:
                raise ProviderError("keine Antwort")
            return f"{w.temp:.0f} °C"

        async def open_sites():
            await self.open.tariffs("DE")
            found, _ = await self.open.tiles(sorted(opendata.around(*a, 4000)), fresh=60, budget=20)
            fast = [s for s in found if not s["ac"]]
            if not fast:
                raise ProviderError(self.open.trouble.get("DE") or "keine Antwort, der Planer nimmt OpenStreetMap")
            return f"{len(fast)} Schnelllader, {sum(1 for s in fast if self.open.prices(s))} mit Preis"

        async def open_nl():
            await self.open.tariffs("NL")
            found, _ = await self.open.tiles(sorted(opendata.around(52.15, 5.40, 4000)), fresh=60, budget=20)
            fast = [s for s in found if not s["ac"] and s["land"] == "NL"]
            if not fast:
                raise ProviderError(self.open.trouble.get("NL") or "keine Antwort")
            return f"{len(fast)} Schnelllader, {sum(1 for s in fast if self.open.prices(s))} mit Preis"

        await step("Route (OSRM)", free_route)
        if self.open:
            await step("Ladesäulen Deutschland (MobiData BW)", open_sites)
            await step("Ladesäulen Niederlande (NDW)", open_nl)
        await step("Ladesäulen (OpenStreetMap)", free_stations)
        await step("Ortssuche", places)
        await step("Wetter", weather)
        if self.key:
            async def tt_route():
                r = await self.route([a, b], 120)
                if r.source != "TomTom":
                    raise ProviderError("Schlüssel wird für Routen abgelehnt")
                state["t"] = r
                return f"{r.metres / 1000:.1f} km, {r.delay // 60} min Stau"

            async def tt_stations():
                state["s"] = await self._tomtom_stations(state.get("t") or state["r"], 50)
                if not state["s"]:
                    raise ProviderError("keine gefunden, der Planer nimmt OpenStreetMap")
                return f"{len(state['s'])} Standorte"

            async def tt_avail():
                for s in state.get("s", []):
                    got = await self.availability(s)
                    if got:
                        return f"{s['name']}: {got['free']} von {got['total']} frei"
                raise ProviderError("nicht freigeschaltet, der Planer rechnet ohne Belegung")

            async def tt_live():
                r = state.get("t") or state["r"]
                got = await self.live(stretch(r.points, r.cum, 0.0, r.metres), 120, 500)
                if not got:
                    raise ProviderError("nicht zu haben, unterwegs zählt dann nur der Verkehr zwischen den Halten")
                return f"{got[0].secs[-1] / 60:.0f} min auf derselben Strecke" + (f", {(got[0].secs[-1] - got[1].secs[-1]) / 60:.0f} min schneller über {got[1].via or 'einen anderen Weg'}" if got[1] else "")

            await step("TomTom Route mit Verkehr", tt_route)
            await step("TomTom bessere Strecke unterwegs", tt_live)
            await step("TomTom Ladesäulen", tt_stations)
            await step("TomTom Belegung", tt_avail)
        return result


# ---------- Auswertung der Antworten ----------

NUM = re.compile(r"(\d+(?:[.,]\d+)?)")
LEGAL = re.compile(r"\s*\b(GmbH( & Co\.? ?KG)?|mbH|AG|SE|KG|B\.?V\.?|S\.?A\.?|e\.? ?V\.?)\b\.?", re.I)
KNOWN = ("EnBW", "EWE Go", "Aral pulse", "IONITY", "Fastned", "Allego", "Tesla", "Shell Recharge", "TotalEnergies", "E.ON", "Lidl", "Kaufland", "ALDI", "Mer", "Citywatt",
         "Electra", "Pfalzwerke", "MAINGAU", "Vattenfall", "Westenergie", "AVIA Volt", "ORLEN", "bp pulse", "Eulektro", "ChargePoint", "Tango", "Eneco", "E-Flux")
ALIAS = {"de*ewe": "EWE Go", "ewe": "EWE Go"}


def _num(text):
    """Größte Zahl im Text, etwa bei „50 kW;300 kW“."""
    found = [float(x.replace(",", ".")) for x in NUM.findall(str(text or ""))]
    return max(found) if found else None


def operator(tags):
    """Kurzer, einheitlicher Name: „EnBW Energie Baden-Württemberg AG“ wird zu „EnBW“."""
    raw = [str(tags[k]) for k in ("brand", "network", "operator", "name") if tags.get(k)]
    for r in raw:
        if r.lower() in ALIAS:
            return ALIAS[r.lower()]
        if r.lower().startswith("essent"):
            return "E.ON"
    for name in KNOWN:
        if any(re.match(re.escape(name) + r"\b", r, re.I) for r in raw):
            return name
    return (LEGAL.sub("", raw[0]).strip() or raw[0]) if raw else "Ladesäule"


def brand(name):
    """Betreibername aus den offenen Daten in der Schreibweise der App."""
    return operator({"operator": " ".join(str(name or "").split())}) if name else ""


def parse_overpass(data):
    out = []
    for e in data.get("elements") or []:
        t = e.get("tags") or {}
        lat, lon = e.get("lat") or (e.get("center") or {}).get("lat"), e.get("lon") or (e.get("center") or {}).get("lon")
        if lat is None or lon is None:
            continue
        if t.get("access") in ("private", "no", "customers") or t.get("disused") == "yes" or t.get("motorcar") == "no" or t.get("hgv") == "only":
            continue
        kw = _num(t.get("socket:type2_combo:output")) or _num(t.get("charging_station:output")) or _num(t.get("maxpower"))
        if kw and kw > 1000:  # in Watt eingetragen
            kw /= 1000
        count = _num(t.get("socket:type2_combo"))
        if count is None or count > 80:
            count = _num(t.get("capacity"))
        name = operator(t)
        street = " ".join(x for x in (t.get("addr:street"), t.get("addr:housenumber")) if x)
        city = t.get("addr:city") or ""
        out.append({"id": f"osm{e['type'][0]}{e['id']}", "name": name[:60], "title": (t.get("name") or "")[:60], "lat": lat, "lon": lon,
                    "kw": kw or 50.0, "kw_known": bool(kw), "count": int(count) if count else 0,
                    "addr": ", ".join(x for x in (street, city) if x), "hours": t.get("opening_hours", ""), "src": "osm"})
    return cluster(out)


def join(first, second, within=150):
    """Zwei Quellen zusammenlegen. Denselben Betreiber am selben Platz gibt es nur einmal, die Angaben ergänzen sich.

    Meldet der Betreiber selbst (offene Daten), fällt auch ein Eintrag mit anderem Namen am selben Fleck weg: Karten führen oft den Grundstückseigentümer."""
    out = [dict(s) for s in first]
    cells = {}
    for o in out:
        cells.setdefault((round(o["lat"], 2), round(o["lon"], 2)), []).append(o)
    for s in second:
        la, lo = round(s["lat"], 2), round(s["lon"], 2)
        near = [o for a in (-0.01, 0, 0.01) for b in (-0.01, 0, 0.01) for o in cells.get((round(la + a, 2), round(lo + b, 2)), ()) if not o.get("ac")]
        same = other = None
        for o in near:
            d = dist((o["lat"], o["lon"]), (s["lat"], s["lon"]))
            if o["name"].lower() == s["name"].lower() and d < within:
                same = o
                break
            if o.get("src") == "open" and s.get("src") != "open" and d < 60:
                other = o
        if same:
            if not same.get("avail_id"):
                same["avail_id"] = s.get("avail_id")
            if same.get("detour_s") is None and s.get("detour_s") is not None:
                same["detour_s"] = s["detour_s"]
            same["hours"] = same.get("hours") or s.get("hours") or ""
            if same.get("src") != "open":
                same["count"] = max(same["count"] or 0, s["count"] or 0)
                if s["kw_known"] and (not same["kw_known"] or s["kw"] > same["kw"]):
                    same["kw"], same["kw_known"] = s["kw"], True
        elif not other:
            o = dict(s)
            o.setdefault("land", opendata.COUNTRIES.at(o["lat"], o["lon"]) or "DE")
            out.append(o)
            cells.setdefault((la, lo), []).append(o)
    return out


def cluster(stations, within=120):
    """Mehrere Einträge desselben Betreibers am selben Platz zusammenfassen."""
    out = []
    for s in sorted(stations, key=lambda x: -x["kw"]):
        for o in out:
            if o["name"].lower() == s["name"].lower() and dist((o["lat"], o["lon"]), (s["lat"], s["lon"])) < within:
                if s["kw"] >= o["kw"] * 0.6:
                    o["count"] += s["count"] or 1
                break
        else:
            out.append(dict(s))
    return out


def parse_tomtom_station(r):
    connectors = [c for c in (r.get("chargingPark") or {}).get("connectors") or [] if c.get("connectorType") == "IEC62196Type2CCS"]
    if not connectors or "position" not in r:
        return None
    kw = max(float(c.get("ratedPowerKW") or 0) for c in connectors)
    poi = r.get("poi") or {}
    brand = next((b.get("name") for b in poi.get("brands") or [] if b.get("name")), None)
    return {"id": "tt" + str(r.get("id", ""))[:60], "name": operator({"brand": brand, "name": poi.get("name")})[:60], "title": (poi.get("name") or "")[:60],
            "lat": r["position"]["lat"], "lon": r["position"]["lon"], "kw": kw or 50.0, "kw_known": kw > 0,
            "count": len([c for c in connectors if float(c.get("ratedPowerKW") or 0) >= kw * 0.6]),
            "addr": (r.get("address") or {}).get("freeformAddress", "")[:120], "hours": "", "src": "tomtom",
            "avail_id": ((r.get("dataSources") or {}).get("chargingAvailability") or {}).get("id"),
            "detour_s": r.get("detourTime")}


def parse_availability(data):
    free = total = 0
    for c in data.get("connectors") or []:
        cur = (c.get("availability") or {}).get("current") or {}
        free += int(cur.get("available") or 0)
        total += int(c.get("total") or sum(int(cur.get(k) or 0) for k in ("available", "occupied", "reserved", "unknown", "outOfService")))
        if int(cur.get("unknown") or 0) >= int(c.get("total") or 1):
            return None
    return {"free": free, "total": total, "ts": int(time.time())} if total else None


def parse_tomtom_places(data):
    out = []
    for r in data.get("results") or []:
        if "position" not in r:
            continue
        a = r.get("address") or {}
        name = (r.get("poi") or {}).get("name") or a.get("freeformAddress") or ""
        sub = a.get("freeformAddress", "") if (r.get("poi") or {}).get("name") else a.get("countrySubdivision", "")
        if name:
            out.append({"name": name[:80], "sub": sub[:100], "lat": r["position"]["lat"], "lon": r["position"]["lon"], "town": r.get("type") == "Geography"})
    return out


def parse_photon(data):
    out, seen = [], set()
    for f in data.get("features") or []:
        p, c = f.get("properties") or {}, (f.get("geometry") or {}).get("coordinates")
        if not c:
            continue
        street = " ".join(x for x in (p.get("street"), p.get("housenumber")) if x)
        name = p.get("name") or street
        if not name:
            continue
        town = " ".join(x for x in (p.get("postcode"), p.get("city")) if x)
        parts = [street if street != name else "", town or p.get("county", ""), p.get("state", ""),
                 "" if p.get("countrycode") == "DE" else p.get("country", "")]
        sub = ", ".join(x for x in parts if x and x != name)
        if (name, sub) in seen:
            continue
        seen.add((name, sub))
        out.append({"name": name[:80], "sub": sub[:100], "lat": c[1], "lon": c[0], "town": p.get("osm_key") == "place"})
    return out


def parse_nominatim(data):
    out = []
    for r in data if isinstance(data, list) else []:
        full = r.get("display_name", "")
        name = r.get("name") or full.split(",")[0]
        rest = full[len(name):].lstrip(", ") if full.startswith(name) else full
        out.append({"name": name[:80], "sub": rest[:100], "lat": float(r["lat"]), "lon": float(r["lon"]), "town": r.get("category") in ("place", "boundary")})
    return out


def parse_meteo(data):
    rows = [d["current"] if "current" in d else {k: v[0] for k, v in d["hourly"].items()} for d in (data if isinstance(data, list) else [data])]
    n = len(rows)
    x = sum(r["wind_speed_10m"] * math.sin(math.radians(r["wind_direction_10m"])) for r in rows) / n
    y = sum(r["wind_speed_10m"] * math.cos(math.radians(r["wind_direction_10m"])) for r in rows) / n
    return Weather(temp=sum(r["temperature_2m"] for r in rows) / n, wind=math.hypot(x, y),
                   wind_from=(math.degrees(math.atan2(x, y)) + 360) % 360,
                   rain=sum(r.get("precipitation") or 0 for r in rows) / n > 0.1, known=True)


def _utc(ts):
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(ts))


def parse_summary(data):
    """Fahrzeit und Stau in Sekunden."""
    got = data["routes"][0]["summary"]
    return float(got["travelTimeInSeconds"]), float(got.get("trafficDelayInSeconds") or 0)


def parse_skies(data, times, start):
    """Stundenwerte je Ort, start: Zeitstempel der ersten Stunde."""
    out = []
    for place, t in zip(data if isinstance(data, list) else [data], times, strict=True):
        h = place["hourly"]
        i = min(len(h["temperature_2m"]) - 1, max(0, round((t - start) / 3600)))
        temp, wind, course = (h[k][i] for k in ("temperature_2m", "wind_speed_10m", "wind_direction_10m"))
        if temp is None:  # weiter in der Zukunft als die Vorhersage reicht
            out.append(Weather())
            continue
        out.append(Weather(float(temp), float(wind or 0), float(course or 0), float(h["precipitation"][i] or 0) > 0.1, True))
    return out


FOOD = {"RESTAURANT": "Essen", "CAFE_PUB": "Café", "MARKET": "Einkauf"}
SHOPS = re.compile(r"supermarkt|supermarket|hypermarket|bäcker|baker|convenience|lebensmittel", re.I)
TOILET = re.compile(r"toilet|\bwc\b", re.I)


def parse_nearby(data):
    """Umgebung aus TomTom, Öffnungszeiten als Zeitstempel."""
    out = []
    for r in data["results"]:
        poi = r.get("poi") or {}
        codes = {c.get("code") for c in poi.get("classifications") or []}
        words_ = " ".join(poi.get("categories") or [])
        kind = "WC" if TOILET.search(words_) else next((v for k, v in FOOD.items() if k in codes), None) or ("Einkauf" if "SHOP" in codes and SHOPS.search(words_) else None)
        if not kind or not poi.get("name"):
            continue
        if kind == "Essen" and re.search(r"fast food|schnell", words_, re.I):
            kind = "Imbiss"
        ranges = (poi.get("openingHours") or {}).get("timeRanges")
        out.append({"name": poi["name"][:50], "kind": kind, "m": round(float(r.get("dist") or 0)), "hours": [[_stamp(x["startTime"]), _stamp(x["endTime"])] for x in ranges] if ranges else None})
    return sorted(out, key=lambda x: x["m"])


def _stamp(t):
    """„2026-12-24“, 17 Uhr 30 in deutscher Zeit als Zeitstempel."""
    y, m, d = (int(x) for x in t["date"].split("-"))
    return dt.datetime(y, m, d, tzinfo=ZoneInfo("Europe/Berlin")).timestamp() + (int(t.get("hour") or 0) * 60 + int(t.get("minute") or 0)) * 60


def _open_at(ranges, when):
    if not ranges or when is None or not ranges[0][0] - 86400 < when < ranges[-1][1] + 86400:
        return None
    return any(a <= when < b for a, b in ranges)


OSM_KIND = {"restaurant": "Essen", "fast_food": "Imbiss", "cafe": "Café", "ice_cream": "Café", "toilets": "WC", "supermarket": "Einkauf", "bakery": "Bäcker", "convenience": "Einkauf", "kiosk": "Einkauf"}


def parse_nearby_osm(data, lat, lon):
    out = []
    for e in data.get("elements") or []:
        t = e.get("tags") or {}
        a, b = e.get("lat") or (e.get("center") or {}).get("lat"), e.get("lon") or (e.get("center") or {}).get("lon")
        kind = OSM_KIND.get(t.get("amenity")) or OSM_KIND.get(t.get("shop"))
        if a is None or not kind or t.get("access") in ("private", "no"):
            continue
        always = [[0, 4e9]] if t.get("opening_hours") == "24/7" else None
        out.append({"name": (t.get("name") or t.get("brand") or kind)[:50], "kind": kind, "m": round(dist((lat, lon), (a, b))), "hours": always})
    return sorted(out, key=lambda x: x["m"])


def headwind(weather, a, b):
    """Gegenwindanteil in Autohöhe, positiv bremst."""
    if weather.wind < 0.5:
        return 0.0
    return 0.65 * weather.wind * math.cos(math.radians(weather.wind_from - bearing(a, b)))
