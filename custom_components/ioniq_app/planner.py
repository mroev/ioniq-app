"""Laderoutenplaner.

1. Strecken holen: die schnellste, dazu andere Wege. Je Strecke Höhe und Wetter, daraus der Verbrauch je Meter.
2. Reicht der Akku mit der gewünschten Reserve, ist nichts zu tun.
3. Sonst alle Säulen entlang jeder Strecke holen, je Säule Preis und Öffnung zur Ankunftszeit bestimmen und je Abschnitt die
   besten behalten: nach Preis, nach Zeit, nach beidem und die Lieblingsbetreiber.
4. Die Suche (search.py) findet die Halte mit dem kleinsten Aufwand: Fahrzeit, Umweg, Ladezeit nach Ladekurve, Kosten. Das läuft mit
   verschiedenen Gewichten, daraus werden die Varianten. Zwischenziele sind Pflichthalte, dort kann das Auto nebenbei laden.
5. Die Strecke über die gewählten Säulen neu holen und jede Etappe mit den echten Werten nachrechnen, samt Vorheizen des Akkus.
   Reicht eine Etappe nicht, mit Aufschlag wiederholen.
6. Alle Vorschläge auf allen Strecken konkurrieren. Dazu kommen „langsamer und ohne Laden“ und „ohne Autobahn“, wenn sie etwas bringen.

Passt mit den gewählten Filtern nichts, werden sie Stufe für Stufe gelockert, und der Plan sagt, was sich geändert hat.
"""

import asyncio
import datetime as dt
import math
import secrets
import time
from collections import OrderedDict
from dataclasses import dataclass, field, replace
from urllib.parse import urlencode

from . import energy, hours, opendata, prices
from .conditions import Conditions, anchored, profile
from .geo import at, cumulative, dist, encode, interp, project, simplify
from .meteo import AHEAD_S, raster
from .pause import SPOTS, WISHES, Pause
from .providers import ProviderError, road_names
from .search import NOTHING, UNMET, along, optimise, thin

WEIGHT = {"fast": 0.4, "balanced": 3.5, "cheap": 12.0}  # Minuten, die ein Euro wert ist
CORRIDOR_M = 4000
WIDE_M = 12_000  # letzter Versuch, wenn direkt an der Strecke nichts passt
SLOW_KW = 45
BOTHER = 3.0    # Minuten, die ein weiterer Stopp gefühlt kostet, über die reine Zeit hinaus
SLACK = 2          # so viel Prozent weniger am Ziel sind in Ordnung, wenn das einen Ladestopp spart
PATIENCE_S = 2.5  # so lange wartet ein fertiger Plan auf die Belegung der gewählten Säulen
PERCENT = list(range(101))
QUIRKS = {"tesla": 4.0}  # Minuten extra: Die Kabel der älteren Säulen reichen nicht bis zum Anschluss vorne rechts, man parkt quer
SKY_M = 35_000   # so dicht liegen die Wetterpunkte
WALK_M = 700     # so weit läuft man vom Zwischenziel oder Ziel zur Säule
DC_STAY = 90     # Minuten: Bei längerem Aufenthalt blockiert ein Schnelllader nur
AVOID = {"motorways": "Autobahnen", "tollRoads": "Mautstraßen", "ferries": "Fähren"}
ALT_EXTRA = 1500  # Sekunden, die ein anderer Weg länger dauern darf, damit er überhaupt geprüft wird


class PlanError(Exception):
    """Meldung für den Nutzer."""


def gmaps(stops, dest, avoid=""):
    """Navigation ab dem aktuellen Standort. Google nimmt im Browser am Handy bis zu 3 Zwischenziele an, in der App bis 9."""
    q = {"api": "1", "destination": f"{dest['lat']:.6f},{dest['lon']:.6f}", "travelmode": "driving", "dir_action": "navigate"}
    if stops:
        q["waypoints"] = "|".join(f"{s['lat']:.6f},{s['lon']:.6f}" for s in stops[:9])
    if avoid:
        q["avoid"] = avoid
    return "https://www.google.com/maps/dir/?" + urlencode(q)


@dataclass
class Wish:
    """Was der Nutzer will."""
    start: dict
    dest: dict
    via: list            # Zwischenziele mit Aufenthalt in Minuten: {lat, lon, name, stay}
    soc: float
    arrival: float
    now: float
    strategy: str
    exclude: set = field(default_factory=set)
    pin: set = field(default_factory=set)
    only: tuple = ()
    extra: float = 1.0
    load: str = ""
    avoid: tuple = ()    # etwa ("motorways",)
    cruise: float = 120
    weather: object = None
    pause: tuple = ()    # was es am Ladestopp geben soll: "wc", "food", "shop"
    heading: float = None  # Fahrtrichtung am Start, wenn das Auto schon rollt
    lead: float = 0.0    # so viele Meter hinter dem Start kommt keine Säule infrage: Bis der Fahrer es gelesen hat, ist er daran vorbei
    cold: float = 1.0    # wie weit das Auto beim Losfahren ausgekühlt ist: 1 = ganz, 0 = es fährt gerade

    @property
    def points(self):
        return [(p["lat"], p["lon"]) for p in (self.start, *self.via, self.dest)]


@dataclass
class Job:
    """Alles, was für eine Strecke feststeht."""
    wish: Wish
    route: object
    around: object       # Conditions
    kwh: list
    veh: object
    settings: dict
    kind: str = ""       # "": der übliche Weg, "other": ein anderer, "land": ohne Autobahn, "slow": langsamer
    halts: list = field(default_factory=list)   # Knoten der Zwischenziele
    routes: dict = field(default_factory=dict)  # schon geholte Strecken über dieselben Stopps
    late: dict = field(default_factory=dict)    # Minuten, die eine Säule auf der echten Strecke mehr kostet als geschätzt
    tables: dict = field(default_factory=dict)  # Ladezeit je Leistung
    asked: float = 0.0   # gewünschte Reserve am Ziel, wenn ein bisschen weniger einen ganzen Stopp spart
    doubt: float = 0.1   # so viel mehr Verbrauch ist auf dieser Fahrt noch gut möglich

    def __post_init__(self):
        self.sky = self.around.mean
        self.chill = energy.battery_factor(self.sky.temp, self.p["precondition"])
        self.marks = [self.route.cum[i] for i in self.route.legs[:-1]]  # Meter der Zwischenziele
        self.shape, self._usual, self.road = None, None, self.route.via

    def compare(self, usual):
        """Ein Punkt, an dem dieser Weg klar neben dem üblichen liegt. Er lenkt Google Maps auf diesen Weg. Dazu die Straßen, die ihn ausmachen."""
        line = simplify(usual.points, 60)
        self._usual = line, cumulative(line)
        spot = lambda s: dict(zip(("lat", "lon"), at(self.route.points, self.route.cum, s)))
        own = [(n, b - a) for n, a, b in self.route.roads if self.aside(spot((a + b) / 2)) > 1500]
        self.road = road_names([x for x in own if x[0][:1] in "AB"]) or road_names(own) or self.route.via
        s, off = max(((s, self.aside({"lat": p[0], "lon": p[1]})) for s, p in ((self.route.metres * k / 60, at(self.route.points, self.route.cum, self.route.metres * k / 60)) for k in range(4, 57))), key=lambda x: x[1])
        if off > 2000:
            p = at(self.route.points, self.route.cum, s)
            self.shape = {"lat": p[0], "lon": p[1], "s": s}

    def aside(self, spot):
        """Meter neben dem üblichen Weg."""
        return project((spot["lat"], spot["lon"]), *self._usual)[1] if self._usual else 0.0

    @property
    def p(self):
        return self.settings["plan"]

    @property
    def later(self):
        return self.wish.now if self.wish.now > time.time() + 900 else None

    @property
    def lean(self):
        """Eine Spur weniger Reserve am Ziel. Unter 10 % geht es dadurch nie."""
        return max(min(self.wish.arrival, 10), self.wish.arrival - SLACK)

    def relax(self):
        self.asked, self.wish = self.wish.arrival, replace(self.wish, arrival=self.lean)

    def base(self, kw):
        if kw not in self.tables:
            self.tables[kw] = energy.charge_table(self.veh, kw, self.chill)
        return self.tables[kw]

    def used(self, s):
        """Prozentpunkte vom Start bis Meter s."""
        return interp(self.route.cum, self.kwh, s) / self.veh.cap * 100

    def clock(self, s, leg=0):
        """Wann das Auto ungefähr dort ist, mit Aufenthalten und grob geschätzten Ladepausen."""
        pause = 30 * max(0, math.ceil((self.used(s) - self.wish.soc + 15) / 60))
        return self.wish.now + interp(self.route.cum, self.route.secs, s) + (pause + sum(v["stay"] for v in self.wish.via[:leg])) * 60

    def warm(self, kw, temp, since_h=None):
        """Prozentpunkte fürs Vorheizen des Akkus vor einer Schnellladung."""
        return energy.warm_kwh(temp, since_h) / self.veh.cap * 100 if self.p["precondition"] and kw >= energy.WARM_FROM else 0.0


@dataclass
class Halt:
    """Ein Halt im nachgerechneten Vorschlag."""
    node: dict
    soc0: float
    soc1: float
    fill: dict | None = None   # Säule am Zwischenziel
    need: int = 0              # so viel Prozent braucht es mindestens bis zum nächsten Halt


@dataclass
class Fit:
    """Ein nachgerechneter Vorschlag."""
    job: Job
    halts: list
    full: object
    kwh: list            # mit Vorheizen
    relaxed: bool
    minutes: float       # Fahren, Laden und Unbequemlichkeit
    cost: float
    plain: float = 0.0   # Fahren und Laden
    where: object = None  # Meter hier in Meter auf der geplanten Strecke
    times: list = field(default_factory=list)  # je Halt: Ankunft und Abfahrt
    nodes: list = field(default_factory=list)  # die Säulen, unter denen gewählt wurde, mit Preisen zur passenden Uhrzeit
    closed: bool = False  # eine der Säulen hat dann doch zu

    def effort(self, key):
        return self.minutes + WEIGHT[key] * self.cost

    @property
    def same(self):
        """Zwei Vorschläge mit demselben Schlüssel sind dieselbe Fahrt."""
        return self.job.kind in ("slow", "land") and self.job.kind, round(self.full.metres / 1500), tuple((h.node["key"], round(h.soc1)) for h in self.halts if not h.node.get("halt") or h.fill)


@dataclass
class Found:
    """Ergebnis der Suche auf einer Strecke."""
    fits: dict
    spots: list
    nodes: list
    source: str
    hints: list
    liked: list


def starts(wish, route, stays=None):
    """Jedes Losfahren mit kaltem Auto für conditions.profile. stays: Minuten Aufenthalt je Etappenende, sonst die der Zwischenziele. Beim Schnellladen bleibt das Auto warm."""
    return [(0.0, wish.cold), *((route.cum[i], energy.cooled(stay / 60)) for stay, i in zip([v["stay"] for v in wish.via] if stays is None else stays, route.legs) if stay)]


def words(names):
    return names[0] if len(names) == 1 else ", ".join(names[:-1]) + " und " + names[-1]


def clean(points):
    """Zwischenziele mit Aufenthalt in Minuten."""
    return [{"lat": float(v["lat"]), "lon": float(v["lon"]), "name": str(v.get("name") or "Zwischenziel"), "stay": max(0, min(4320, int(v.get("stay") or 0)))} for v in points]


class Planner:
    def __init__(self, store, providers, factor, start=lambda: 1.0, doubt=lambda: 0.1):
        self.store, self.providers = store, providers
        self.factor, self.start, self.doubt = factor, start, doubt  # was die App über den Verbrauch gelernt hat und wie sicher sie ist
        self.pause = Pause(store, providers)
        self.late = OrderedDict()  # Säule: (Kurs, Minuten Umweg, Zeit). Aus früheren Plänen, damit der nächste weniger Strecken holen muss
        self.memo = OrderedDict()  # Plan: (Vorschlag, Fund). Für den Ratgeber und für Ladeziele von Hand

    @property
    def crowd(self):
        """Was die App über die Belegung gelernt hat."""
        return getattr(self.providers.open, "crowd", None)

    def vehicle(self, extra=1.0, load=""):
        return energy.Vehicle.from_settings(self.store.settings["car"], self.factor() * extra, load, self.start())

    def wish(self, start, dest, soc, *, via=(), arrival_soc=None, exclude=(), pin=(), extra=1.0, weather=None, now=None, only=(), strategy=None, cruise=None, load="", avoid=(), pause=(), heading=None, lead=0.0, cold=1.0):
        """Angaben prüfen und mit den Einstellungen auffüllen."""
        p = self.store.settings["plan"]
        if not 1 <= soc <= 100:
            raise PlanError("Der Akkustand fehlt")
        w = Wish(start, dest, clean(via), float(soc), p["arrival_soc"] if arrival_soc is None else max(3, min(90, arrival_soc)), time.time() if now is None else now,
                 strategy if strategy in WEIGHT else p["strategy"], {x.split("@")[0] for x in exclude}, set(pin), tuple(only), extra, load if load in energy.LOADS else "", tuple(x for x in avoid if x in AVOID),
                 max(80, min(170, cruise or p["cruise_kmh"])), weather, tuple(x for x in WISHES if x in pause), heading, lead, cold)
        for a, b in zip(w.points, w.points[1:]):
            if dist(a, b) < 150:
                raise PlanError("Start und Ziel liegen am selben Ort")
            if dist(a, b) > 1_800_000:
                raise PlanError("Das Ziel ist zu weit weg")
        return w

    async def plan_by(self, arrive, start, dest, soc, **options):
        """Planen auf eine Ankunftszeit: Abfahrt so verschieben, dass es passt."""
        options.pop("now", None)
        variants, stays = options.pop("variants", False), sum(v["stay"] for v in clean(options.get("via") or ()))
        points = self.wish(start, dest, soc, **{k: v for k, v in options.items() if k not in ("step", "show")}).points
        rough = sum(dist(a, b) for a, b in zip(points, points[1:])) * 1.25 / (85 / 3.6)
        soonest, depart = time.time(), arrive - rough * 1.25 - stays * 60
        for turn in range(4):
            got = await self.plan(start, dest, soc, now=max(soonest, depart), variants=variants and turn > 0, **options)
            late = got["eta"] - arrive
            if depart <= soonest and late > 0:
                if turn or not variants:
                    break
                continue
            if -420 <= late <= 0 and (turn or not variants):
                return got | {"arrive": arrive}
            if not -420 <= late <= 0:
                depart = max(soonest, depart - late - 180)
        if got["eta"] > arrive + 60:
            got["hints"].insert(0, f"Bis {hm(arrive)} Uhr schaffst du es nicht mehr, frühestens um {hm(got['eta'])} Uhr")
        return got | {"arrive": arrive}

    async def plan(self, start, dest, soc, *, variants=False, ways=False, again=True, step=lambda text: None, show=lambda preview: None, **options):
        """start, dest: {lat, lon, name}. via: Zwischenziele mit Aufenthalt (stay, Minuten). extra: Aufschlag auf den Verbrauch, etwa aus der laufenden Fahrt.

        only: nur diese Betreiber, wenn es damit geht. pin: hier auf jeden Fall laden. load: was außen am Auto hängt. variants: auch andere Lösungen und alle Säulen am Weg. ways: nur zusätzlich andere Strecken prüfen.
        step: bekommt während der Rechnung einen kurzen Text, was gerade läuft. show: bekommt die Strecke, sobald sie da ist."""
        wish = self.wish(start, dest, soc, **options)
        p, strategy = self.store.settings["plan"], wish.strategy
        spent, mark, spurned = {}, [time.monotonic()], []

        def lap(name):
            t = time.monotonic()
            spent[name], mark[0] = round(spent.get(name, 0) + t - mark[0], 1), t

        step("Strecke und Verkehr werden geholt")
        later = wish.now if wish.now > time.time() + 900 else None
        try:
            routes = await self.providers.routes(wish.points, wish.cruise, depart=later, more=2 if (variants or ways) and not wish.via else 0, avoid=wish.avoid, heading=wish.heading)
            if not routes:  # ohne TomTom geht das nicht
                routes, spurned = await self.providers.routes(wish.points, wish.cruise, depart=later, heading=wish.heading), [AVOID[x] for x in wish.avoid]
        except ProviderError as e:
            raise PlanError(str(e)) from None
        first = routes[0]
        show({"line": encode(simplify(first.points, 60)), "km": round(first.metres / 1000), "min": round(first.secs[-1] / 60)})
        ways = [first] + [r for r in routes[1:] if r.secs[-1] < first.secs[-1] + ALT_EXTRA]
        around = [asyncio.create_task(self._near(v)) for v in (*wish.via, wish.dest)] if variants or wish.via else []
        try:
            jobs = await asyncio.gather(*(self._job(wish, r, "other" if k else "") for k, r in enumerate(ways)))
            main = jobs[0]
            if around:
                await asyncio.wait(around, timeout=3)
            near = [t.result() if t.done() and not t.cancelled() and not t.exception() else [] for t in around]
        finally:
            for t in around:
                t.cancel()
        for job in jobs:
            job.halts = self._halts(job, near)
            if job is not main:
                job.compare(first)
        lap("route")
        warnings = [] if main.sky.known else [("So weit reicht keine Vorhersage" if wish.now > time.time() + AHEAD_S else "Wetterdienst nicht erreichbar") + f", gerechnet mit {main.sky.temp:.0f} °C" + (" ohne Wind" if main.sky.wind < 0.1 else " und Wind wie zu Hause")]
        if spurned:
            warnings.append(f"{words(spurned)} lassen sich nur mit TomTom-Schlüssel meiden")
        direct = wish.soc - main.kwh[-1] / main.veh.cap * 100
        more = {"direct_soc": round(direct, 1), "strategy": strategy, "only": list(wish.only), "hints": [], "variants": [], "way": [], "dest_spots": near[-1] if near else []}
        if not wish.pin and (self._enough(main) or self._enough(main, main.lean)):
            fit = self._bare(main)
            if not self._enough(main):
                main.relax()
                more["hints"] = [f"Reicht ohne Laden. Du kommst mit {direct:.0f} statt {main.asked:.0f} % an"]
            plan = self._result(fit, None, warnings) | more
            plan["source"]["seconds"] = spent
            self._keep(plan["id"], fit, None)
            return plan

        extras = asyncio.create_task(self._extras(jobs)) if variants and not wish.pin and not wish.only and not wish.via and not wish.avoid else None
        try:
            for turn in range(2):
                keys = [strategy] + [k for k in WEIGHT if k != strategy] if variants else [strategy]
                bar = asyncio.get_running_loop().create_future()  # Aufwand auf dem üblichen Weg, daran messen sich die anderen
                got = await asyncio.gather(self._solve(main, keys, step, lap, bar), *(self._solve(j, [strategy], bar=bar, light=True) for j in jobs[1:]), return_exceptions=True)
                founds = [f for f in got if isinstance(f, Found)]
                for problem in got:
                    if isinstance(problem, BaseException) and not isinstance(problem, PlanError):
                        raise problem
                if not founds:
                    raise got[0]
                usual = [f for found in founds for f in found.fits.values()]
                strict = [f for f in usual if not f.relaxed] or usual
                best = min(strict, key=lambda f: f.effort(strategy))
                rows = {"rec": best}
                if variants:
                    rows |= self._rivals(best, founds, main, await extras if extras else [], strategy)
                home = {id(f): found for found in founds for f in found.fits.values()}
                lap("search")
                step("Belegung an den gewählten Säulen wird geprüft")
                results, seen = {}, {}
                for tag, fit in rows.items():
                    if fit.same not in seen:
                        found = home.get(id(fit))
                        notes = [f"Knapp: Mit {p['min_stop_soc']} % Reserve geht es nicht, geplant mit weniger"] if fit.relaxed else []
                        seen[fit.same] = self._result(fit, found, warnings + notes + ([] if found is None or found.source != "Zwischenspeicher" else ["Säulen aus dem Zwischenspeicher, die Quelle antwortet gerade nicht"]))
                        self._keep(seen[fit.same]["id"], fit, found)
                    results[tag] = seen[fit.same]
                broken = await self._refresh(seen.values())
                lap("status")
                if not broken or not again or turn:
                    break
                wish.exclude |= {s["id"] for s in broken}
                wish.pin -= {s["key"] for s in broken}
                more["hints"] = [f"{words(sorted({s['name'] for s in broken}))} fällt aus, die Säulen dort melden eine Störung"]
        finally:
            if extras:
                extras.cancel()
        result, found = results["rec"], home[id(best)]
        result["source"]["seconds"] = spent
        more["hints"] = founds[0].hints + more["hints"] if founds[0].hints and best.job is main else more["hints"]
        if best.job.asked and result["arrival_soc"] < best.job.asked - 0.5:
            more["hints"] = more["hints"] + [f"Mit {result['arrival_soc']:.0f} statt {best.job.asked:.0f} % am Ziel sparst du einen Ladestopp"]
        if variants:
            slow = results.get("slow")
            if slow and result["stops"]:  # auf eine Empfehlung mit anderem Tempo soll niemand erst stoßen müssen
                sooner, saved = result["total_min"] - slow["total_min"], result["cost"] - slow["cost"]
                if sooner >= 3 or sooner > -1 and saved >= 1:
                    gain = " und ".join(x for x in (f"{sooner:.0f} min schneller" if sooner >= 3 else "", f"{saved:.2f} € günstiger".replace(".", ",") if saved >= 0.5 else "") if x)
                    more["hints"] = [f"Mit Tempo {slow['cruise']:.0f} geht es ohne Laden, {gain}"] + more["hints"]
            more["variants"] = self._label(results)
            inside = {s["key"] for r in results.values() for s in r["stops"]}
            more["way"] = [self._way(n, best.job, inside) for n in found.spots if n["why"] != "raus"]
        return result | more

    def _keep(self, plan_id, fit, found):
        self.memo[plan_id] = (fit, found)
        while len(self.memo) > 24:
            self.memo.popitem(last=False)

    # ---------- Strecken vorbereiten ----------

    async def _job(self, wish, route, kind="", around=None):
        """Wetter und Höhe entlang der Strecke holen und den Verbrauch rechnen."""
        if around is None:
            m = route.metres
            count = max(3, min(12, math.ceil(m / SKY_M) + 1))
            marks = [m * (k + 0.5) / count for k in range(count)]
            grid = raster(route.points, route.cum)
            spots = [at(route.points, route.cum, s) for s in marks]
            heights = asyncio.create_task(self.providers.heights([p for _, p in grid]))
            if wish.weather is not None:
                skies = [wish.weather] * count
            else:
                rough = wish.soc / 100 * 41 / 0.17 * 1000  # Meter bis zur ersten Ladepause
                stays = [sum(v["stay"] for v, i in zip(wish.via, route.legs) if route.cum[i] <= s) for s in marks]
                skies = await self.providers.skies(spots, [wish.now + interp(route.cum, route.secs, s) + 60 * (30 * max(0, math.ceil((s - rough) / 160_000)) + stay) for s, stay in zip(marks, stays)])
            try:
                levels = await heights
            except ProviderError:
                levels = []
            around = Conditions(marks, skies, [s for s, _ in grid], levels)
        veh = self.vehicle(wish.extra, wish.load)
        kwh = await asyncio.to_thread(profile, route, veh, around, starts=starts(wish, route))
        return Job(wish, route, around, kwh, veh, self.store.settings, kind, doubt=self.doubt())

    async def _near(self, spot):
        """Säulen in Laufweite, auch langsame: fürs Laden während des Aufenthalts und am Ziel."""
        try:
            found, _ = await self.providers.near(spot["lat"], spot["lon"], WALK_M, budget=3.0)
        except ProviderError:
            return []
        s, out, day = self.store.settings, [], time.time() + 3600
        avoid = [x.lower() for x in s["plan"]["avoid"] if x.strip()]
        for x in found:
            if any(a in x["name"].lower() for a in avoid) or x["kw"] < 3:
                continue
            offer = prices.offer(s, x["name"], x["kw"], day, x.get("tar") or (), x.get("land") or "DE")
            out.append({"id": x["id"], "name": x["name"], "addr": x.get("addr", ""), "lat": x["lat"], "lon": x["lon"], "kw": x["kw"], "count": x["count"], "ac": bool(x.get("ac")), "m": round(x["m"] * 1.25),
                        "ct": round(offer["ct"], 1), "sure": offer["sure"], "how": offer["how"], "kind": offer["kind"], "fee": prices.fee_text(offer), "offer": offer, "land": x.get("land") or "DE", "avail": opendata.avail(x) if x.get("src") == "open" else None})
        out.sort(key=lambda x: (x["ct"] + (0 if x["sure"] else 8) + x["m"] / 40 - min(x["count"] or 1, 4)))
        return out[:8]

    def _halts(self, job, near):
        """Zwischenziele als Pflichthalte, mit den Säulen, an denen das Auto währenddessen laden kann."""
        out = []
        for k, (v, s) in enumerate(zip(job.wish.via, job.marks)):
            fills = []
            for ac in (True, False):
                if v["stay"] < 20 or not ac and v["stay"] > DC_STAY:
                    continue
                for x in [x for x in (near[k] if k < len(near) else []) if x["ac"] == ac][:2]:
                    base = energy.charge_table(job.veh, x["kw"], 1.0 if ac else job.chill, ac)
                    fills.append({"spot": x, "base": base, "span": max(5.0, v["stay"] - x["m"] / 40 - 4), "loss": energy.AC_LOSS if ac else energy.DC_LOSS})
            out.append({"key": f"halt{k}", "id": f"halt{k}", "halt": True, "pinned": True, "leg": k, "s": s, "t": 0.0, "e_km": 0.0, "e_pct": 0.0, "penalty": 0.0, "doubt": 0.0, "course": 0.0, "spot": v, "stay": v["stay"],
                        "avail": fills, "near": near[k] if k < len(near) else []})
        return out

    def _enough(self, job, arrival=None):
        """Reicht der Akku ohne Laden, auch an jedem Zwischenziel?"""
        left = lambda s: job.wish.soc - job.used(s)
        return left(job.route.metres) >= (job.wish.arrival if arrival is None else arrival) and all(left(s) >= job.p["min_stop_soc"] for s in job.marks)

    @staticmethod
    def _bare(job):
        """Die Fahrt ohne Laden."""
        halts = [Halt(h, job.wish.soc - job.used(h["s"]), job.wish.soc - job.used(h["s"])) for h in job.halts]
        return Fit(job, halts, job.route, job.kwh, False, job.route.secs[-1] / 60, 0.0, job.route.secs[-1] / 60)

    async def _extras(self, jobs):
        """Zwei Wege ohne Stopp, an die kaum jemand denkt: langsamer fahren und Landstraße."""
        main, out, wish = jobs[0], [], jobs[0].wish

        def slower():
            """Das höchste Tempo, bei dem es ohne Laden reicht, auf dem Weg, auf dem das am schnellsten ist."""
            best = None
            for old in jobs:
                for v in range(int(wish.cruise) // 5 * 5 - 5, 85, -5):
                    route = old.route.paced(v)
                    if route is old.route:
                        break
                    job = Job(wish, route, old.around, profile(route, old.veh, old.around, starts=starts(wish, route)), old.veh, old.settings, "slow", doubt=old.doubt)
                    if self._enough(job):
                        job.shape, job._usual, job.road = old.shape, old._usual, old.road
                        if best is None or route.secs[-1] < best.route.secs[-1]:
                            best = job
                        break
            return best

        lack = wish.arrival - (wish.soc - main.kwh[-1] / main.veh.cap * 100)
        fast = sum(b - a for a, b, h in zip(main.route.cum, main.route.cum[1:], main.route.highway) if h)
        if lack < 60:
            job = await asyncio.to_thread(slower)
            if job:
                out.append(self._bare(job))
        if fast > 0.3 * main.route.metres and main.route.metres < 350_000 and lack < 45:
            try:
                routes = await self.providers.routes(wish.points, wish.cruise, depart=main.later, avoid=("motorways",))
                if routes and routes[0].secs[-1] < main.route.secs[-1] + 5400:
                    job = await self._job(wish, routes[0], "land")
                    job.compare(main.route)
                    if self._enough(job):
                        out.append(self._bare(job))
            except ProviderError:
                pass
        return out

    # ---------- Suchen ----------

    async def _solve(self, job, keys, step=lambda text: None, lap=lambda name: None, bar=None, light=False):
        """Beste Halte auf einer Strecke, je Vorliebe einer. light: für die anderen Wege, nur mit den gewünschten Filtern und nur, wenn sie mithalten können."""
        try:
            return await self._solved(job, keys, step, lap, bar, light)
        finally:
            if bar and not light and not bar.done():
                bar.set_result(math.inf)

    async def _solved(self, job, keys, step, lap, bar, light):
        p, wish, route = job.p, job.wish, job.route
        if light and not wish.pin and self._enough(job):  # auf diesem Weg reicht es ohne Laden, auch ein Pausenwunsch erzwingt keinen Stopp
            return Found({k: self._bare(job) for k in keys}, [], [], "", [], [])
        # (Breite, Mindestleistung, nur diese Betreiber, auch Läden, die dann zu haben)
        slow, only = min(SLOW_KW, p["min_power_kw"]), wish.only
        stages = [(CORRIDOR_M, p["min_power_kw"], (), False)]
        if only:  # wer nur bestimmte Betreiber will, nimmt dafür auch einen Umweg
            stages[:0] = [(m, min(50, p["min_power_kw"]), tuple(only), True) for m in (CORRIDOR_M, WIDE_M)]
        if p["min_power_kw"] > 50:
            stages.append((CORRIDOR_M, slow, (), False))
        stages += [(WIDE_M, slow, (), False), (WIDE_M, slow, (), True)]
        if light:
            stages = stages[:1]
        pool, problem, hints, main = {}, None, [], None
        for width, floor_kw, names, shut in stages:
            if width not in pool:
                step(f"{route.metres / 1000:.0f} km Strecke, Säulen am Weg werden geholt")
                try:
                    pool[width] = await self.providers.stations(once(route), corridor_m=width, min_kw=SLOW_KW, light=light)
                except ProviderError as e:
                    raise PlanError(str(e)) from None
                lap("sites")
            found, source = pool[width]
            if self.crowd:
                self.crowd.load([s["id"] for s in found if s.get("src") == "open"])
            spots = await asyncio.to_thread(self._spots, job, found, width, floor_kw, names, shut)
            if wish.pause:
                step("Was es rund um die Säulen gibt, wird nachgesehen")
                blind = await self.pause.load(thin([n for n in spots if not n["why"] or n["pinned"]], route.metres, WEIGHT, SPOTS))  # die aussichtsreichsten genügen
                for n in spots:
                    n |= self._moment(job, n, n["eta"])
                lap("pause")
            nodes = thin([n for n in spots if not n["why"] or n["pinned"]], route.metres, WEIGHT)
            liked = [n for n in nodes if n["liked"]]
            step(f"{sum(1 for n in spots if not n['why'])} Säulen am Weg, Preise und Ladezeiten werden verglichen")
            job.late |= {n["id"]: self.late[n["id"]][1] for n in nodes if self._same_way(n)}
            guess, count = await asyncio.to_thread(self._guess, nodes, job, keys[0])
            if not job.asked and job.lean < wish.arrival:  # zwei Prozent weniger Reserve können einen ganzen Stopp sparen
                other, fewer = await asyncio.to_thread(self._guess, nodes, job, keys[0], job.lean)
                if fewer < count and other < guess - 5:
                    job.relax()
                    guess = other
            if bar and (light or not bar.done()):
                if not light:
                    bar.set_result(guess)
                elif guess > await bar + 12:
                    return Found({}, spots, nodes, source, [], liked)
            names_, jobs = [keys[0]], [self._refine(nodes, job, keys[0], 3 if light else 6)]
            for k in keys[1:]:
                names_.append(k)
                jobs.append(self._refine(nodes, job, k, 4))
            if len(keys) > 1 and liked and len(liked) < len(nodes) and not only:
                names_.append("liked")
                jobs.append(self._refine(liked, job, "balanced", 4))
            main, *others = await asyncio.gather(*jobs, return_exceptions=True)
            if isinstance(main, BaseException):
                raise main
            if main:
                break
            if not names:
                problem = problem or self._why(nodes, job)
        else:
            raise PlanError(problem or "Entlang der Route sind keine passenden Säulen bekannt")
        if only and not names:
            hints.append(f"Nur mit {words(list(only))} reicht es nicht, deshalb sind alle Betreiber dabei")
        if not names and floor_kw < p["min_power_kw"]:
            hints.append(f"Ab {p['min_power_kw']:.0f} kW passt nichts, deshalb auch langsamere Säulen")
        if wish.pause and not light:
            met = {w for h in main.halts for k, w in enumerate(wish.pause) if not h.node.get("halt") and h.node["gives"][-1][0] >> k & 1}
            miss = [WISHES[w] for w in wish.pause if w not in met]
            if blind:
                hints.append(blind)
            elif miss:
                hints.append(f"{words(miss)} zu Fuß gibt es an keiner Säule, die sich lohnt")
        if width == WIDE_M:
            hints.append(f"Direkt an der Strecke passt nichts{f' von {words(list(names))}' if names else ''}, deshalb auch Säulen bis 12 km daneben")
        if shut and not names and any(h.node.get("open", (hours.OPEN,))[0] == hours.MAYBE for h in main.halts):
            hints.append("Es reicht nur mit einer Säule am Supermarkt, der dann zu hat")
        if p["prefer"] and not liked and not only:
            one = len(p["prefer"]) == 1
            gone = any(n["liked"] for n in spots)
            hints.append(f"{words(p['prefer'])} {('hat' if one else 'haben') if gone else 'liegt' if one else 'liegen'} {'am Weg gerade nichts Passendes' if gone else 'nicht auf dem Weg'}, deshalb zählen alle Betreiber")
        return Found({k: f for k, f in zip(names_, [main, *others]) if isinstance(f, Fit)}, spots, nodes, source, hints, liked)

    def _spots(self, job, found, width, floor_kw, only, shut=False):
        """Säulen auf der Strecke mit Preis, Öffnung und Punktzahl. why sagt, warum eine nicht in Frage kommt."""
        out = along(found, job.route, width * 1.5, job.wish.pin)
        avoid = [x.lower() for x in job.p["avoid"] if x.strip()]
        prefer = [x.lower() for x in job.p["prefer"] if x.strip()]
        only = [x.lower() for x in only]
        for n in out:
            low = (n["name"] + " " + n.get("title", "")).lower()
            base = job.base(n["kw"])
            never = ("raus" if n["id"] in job.wish.exclude else "zu nah" if n["s"] < job.wish.lead else "ausgeschlossen" if any(x in low for x in avoid) else "Gegenrichtung" if n["across"] else "",
                     "zu langsam" if n["kw"] < floor_kw else "Filter" if only and n["name"].lower() not in only else "")
            n |= {"times": n["times"] if n.get("times") else hours.from_osm(n.get("hours")), "base": base, "mins": base[76] - base[15], "pinned": n["key"] in job.wish.pin, "liked": any(x in low for x in prefer), "never": never, "shut": shut}
            n |= self._moment(job, n, job.clock(n["s"], n["leg"]))
        return out

    def _moment(self, job, n, eta):
        """Was an einer Säule von der Uhrzeit abhängt: Preis, Öffnung, Belegung und damit die Eignung."""
        name, land = n["name"], n.get("land") or "DE"
        low = (name + " " + n.get("title", "")).lower()
        offer = n["offer"] if n.get("fixed") else prices.offer(job.settings, name, n["kw"], eta, n.get("tar") or (), land)
        now = time.time()
        fresh, soon = now - (n.get("st") or 0), eta - now < 3600
        open_ = hours.during(name, n["times"], eta, 35, land)
        if open_[0] == hours.MAYBE and n.get("busy") and fresh < 1800 and soon:
            open_ = hours.OPEN, "Laden hat zu, dort lädt aber gerade jemand"
        state = opendata.avail(n) if n.get("src") == "open" and fresh < 3 * 3600 else None
        penalty = self.crowd.risk(n, eta, now) if self.crowd else {0: 2.0, 1: 8.0, 2: 2.0, 3: 0.8}.get(n["count"], 0.0)
        penalty += next((v for k, v in QUIRKS.items() if k in low), 0.0)
        penalty += 0 if n.get("kw_known", True) else 6.0
        penalty += 12.0 if open_[0] == hours.MAYBE else 0.0
        penalty -= 1.5 if n["liked"] else 0.0
        gives, lack = self.pause.weigh(n, eta, job.wish.pause) if job.wish.pause else (NOTHING, 0.0)
        penalty += lack
        euro = prices.cost(offer, 0.61 * job.veh.cap / energy.DC_LOSS, n["mins"])
        broken = n.get("down") and not n.get("free") and not n.get("busy") and fresh < 3 * 3600  # was nicht gestört ist, meldet nichts
        why = n["never"][0] or ("gestört" if broken else "geschlossen" if open_[0] == hours.SHUT else "evtl. aus" if open_[0] == hours.MAYBE and not n["shut"] else n["never"][1])
        return {"offer": offer, "ct": offer["ct"], "eta": eta, "open": open_, "state": state, "penalty": penalty, "why": why, "gives": gives,
                "score": {k: 2 * n["t"] + n["doubt"] + n["mins"] + w * euro + penalty for k, w in WEIGHT.items()}}

    def _retimed(self, places, job, fit):
        """Dieselben Säulen zu den Uhrzeiten, die der Vorschlag wirklich ergibt. None, wenn sich an Preis und Öffnung nichts ändert."""
        clock = lambda s: interp(job.route.cum, job.route.secs, s)
        stays = [(h.node["s"], came, left - clock(h.node["s"])) for h, (came, left) in zip(fit.halts, fit.times)]
        mine = {h.node["key"]: came for h, (came, _) in zip(fit.halts, fit.times)}
        out, news = [], False
        for n in places:
            if n.get("halt"):
                out.append(n)
                continue
            eta = mine.get(n["key"]) or clock(n["s"]) + next((late for s, _, late in reversed(stays) if s <= n["s"]), job.wish.now)
            if abs(eta - n["eta"]) > 120:
                new = n | self._moment(job, n, eta)
                news = news or abs(new["ct"] - n["ct"]) >= 0.5 or new["why"] != n["why"] or new["open"][0] != n["open"][0] or new["gives"] != n["gives"]
                n = new
            out.append(n)
        return out if news else None

    def _way(self, n, job, inside):
        """Kurzfassung für Liste und Karte."""
        o = n["offer"]
        return {"id": n["key"], "name": n["name"], "addr": n.get("addr") or f"Bei Kilometer {n['s'] / 1000:.0f}", "lat": n["lat"], "lon": n["lon"], "kw": n["kw"], "count": n["count"], "ct": round(o["ct"], 1), "lo": o["lo"], "how": o["how"], "kind": o["kind"],
                "sure": o["sure"], "fee": prices.fee_text(o), "spot": o["spot"], "avail": n["state"], "km": round(n["s"] / 1000), "detour": round(2 * n["t"]), "open": list(n["open"]), "why": n["why"], "land": n.get("land") or "DE", "plugs": n.get("plugs") or [[n["kw"], n["count"]]],
                "liked": n["liked"], "plan": n["key"] in inside, "soc": round(job.wish.soc - job.used(n["s"])), "eur": round(prices.cost(o, 0.61 * job.veh.cap / energy.DC_LOSS, n["mins"]), 2),
                "min": round(n["mins"]), "leg": n["leg"]}

    # ---------- Vorschläge vergleichen ----------

    @staticmethod
    def _rivals(best, founds, main, extras, strategy):
        """Was neben der Empfehlung einen Blick wert ist. Wer kaum spart oder kaum schneller ist, bekommt keine eigene Karte."""
        out = {}
        usual = [f for found in founds for f in found.fits.values() if not f.relaxed or best.relaxed]
        total = lambda f: f.plain
        slow = next((f for f in extras if f.job.kind == "slow" and total(f) < total(best) + 25), None)
        cheap = min(usual + [f for f in extras if f.job.kind == "land" or f is slow], key=lambda f: (round(f.cost, 1), total(f)))
        fast = min(usual + ([slow] if slow else []), key=lambda f: (round(total(f)), f.cost))
        out["cheap"] = best if best.cost - cheap.cost < 0.5 else cheap
        out["fast"] = best if total(best) - total(fast) < 2 else fast
        liked = next((found.fits["liked"] for found in founds if "liked" in found.fits), None)
        if liked and (not liked.relaxed or best.relaxed):
            out["liked"] = liked
        # Der beste Vorschlag auf einem anderen Weg
        road = [f for f in usual if f.job is not best.job and (f.job.shape or best.job.shape) and f.same != best.same]
        if road:
            other = min(road, key=lambda f: f.effort(strategy))
            if other.effort(strategy) < best.effort(strategy) + 20:
                out["other"] = other
        for f in extras:
            if f.job.kind == "land" and total(f) < total(best) + 40 and best.cost - f.cost > 1.5:
                out["land"] = f
        if slow:  # kaum langsamer und ganz ohne Laden: gleich hinter die Empfehlung
            out = {"slow": slow} | out if total(slow) <= total(best) + 3 else out | {"slow": slow}
        return out

    @staticmethod
    def _label(results):
        """Varianten mit ihren Beinamen, die Empfehlung zuerst."""
        out = []
        for tag, plan in results.items():
            row = next((r for r in out if r["plan"] is plan), None)
            if row:
                row["tags"].append(tag)
            else:
                out.append({"tags": [tag], "plan": plan})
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

    # ---------- Nachrechnen auf der echten Strecke ----------

    def _same_way(self, n):
        """Kennt ein früherer Plan den Umweg zu dieser Säule in dieser Richtung?"""
        got = self.late.get(n["id"])
        return bool(got) and abs((got[0] - n["course"] + 180) % 360 - 180) < 50 and time.time() - got[2] < 7 * 86400

    def _guessed(self, n, known):
        """Minuten, die der Umweg zu einer Säule über die Schätzung hinaus kostet: gemessen, sonst wie im Schnitt der letzten Pläne."""
        if n["id"] in known:
            return known[n["id"]]
        seen = sorted(late for _, late, _ in list(self.late.values())[-60:])
        return max(n["doubt"], min(3.0, max(0.0, seen[len(seen) // 2])) if len(seen) >= 8 else 0.5)

    async def _refine(self, nodes, job, key, rounds=6):
        """Beste Halte suchen und auf der echten Route über die Säulen nachrechnen. Was die echte Route über Umwege verrät, wissen dann alle Vorschläge."""
        safety, best, every, bold = 1.0, None, sorted([*nodes, *job.halts], key=lambda n: n["s"]), False
        for _ in range(rounds):
            known = dict(job.late)
            places = [n for n in every if n.get("halt") or not n["why"] or n["pinned"]]
            ready = self._prepare(places, job, key, known, safety)
            guess, picked, relaxed = await asyncio.to_thread(self._search, ready, job, safety, bold)
            if picked is None or bold and guess > best.effort(key) - 1:
                break
            chosen = [(places[i], depart, None if fill is None else places[i]["avail"][fill]) for i, _, depart, fill in picked]
            full = await self._full(job, [n for n, _, _ in chosen])
            fit = await asyncio.to_thread(self._fit, job, chosen, full, relaxed)
            if fit is None:
                if bold:
                    break
                safety += 0.04
                continue
            later = self._retimed(every, job, fit)
            fit.nodes = [n for n in later or every if not n.get("halt") and (not n["why"] or n["pinned"])]
            closed = {n["key"] for n in later or () if not n.get("halt") and n["why"] and not n["pinned"]}
            fit.closed = any(h.node["key"] in closed for h in fit.halts)
            if best is None or (fit.closed, fit.effort(key)) < (best.closed, best.effort(key)):
                best = fit
            if full is job.route:
                break
            news = later is not None
            every = later or every
            stops = [n for n, _, _ in chosen]
            found = [(stop, max(-1.5 * stop["t"], late)) for stop, late in zip(stops, self._detours(stops, full, job.route)) if not stop.get("halt")]
            for stop, late in found:
                job.late[stop["id"]] = late
                self.late[stop["id"]] = stop["course"], late, time.time()
                self.late.move_to_end(stop["id"])
                news = news or late > self._guessed(stop, known) + 1.5 and not stop["pinned"]
            while len(self.late) > 2000:
                self.late.popitem(last=False)
            if not news:
                if bold or best.relaxed:
                    break
                # Ein Prozent unter der Reserve an der Säule ist erlaubt. Liegt dort etwas klar Besseres, entscheidet die echte Strecke
                bold = True
        return best

    def _guess(self, nodes, job, key, arrival=None):
        """Aufwand und Zahl der Ladestopps nach der Suche, noch ohne die echte Strecke über die Säulen."""
        ready = self._prepare(sorted([*nodes, *job.halts], key=lambda n: n["s"]), job, key, job.late, 1.0)
        need, minutes, soc, opts = self._terms(ready, job, 1.0)
        got = optimise(ready, need, minutes, soc, opts if arrival is None else opts | {"arrival": arrival})
        return (got[0], sum(not ready[i].get("halt") for i, *_ in got[1])) if got else (math.inf, 99)

    async def _full(self, job, halts):
        """Die Strecke über alle Halte. Ohne Säulen ist das die, die wir schon haben."""
        if all(n.get("halt") for n in halts):
            return job.route
        ids = tuple(n["key"] for n in halts)
        if ids not in job.routes:
            spot = lambda n: (n["spot"]["lat"], n["spot"]["lon"]) if n.get("halt") else (n["lat"], n["lon"])
            wish = job.wish
            try:
                points, how = [wish.points[0], *(spot(n) for n in halts), wish.points[-1]], {"depart": job.later, "heading": wish.heading}
                job.routes[ids] = (await self.providers.routes(points, wish.cruise, avoid=wish.avoid, **how) or await self.providers.routes(points, wish.cruise, **how))[0]
            except ProviderError as e:
                raise PlanError(str(e)) from None
        return job.routes[ids]

    @staticmethod
    def _detours(stops, full, direct):
        """Minuten je Stopp, die erst die echte Strecke zeigt: lange Abfahrt, falsche Fahrtrichtung. Negativ, wenn es schneller geht als geschätzt."""
        clock = lambda m: interp(direct.cum, direct.secs, m) / 60
        marks = [0.0] + [clock(s["s"]) for s in stops] + [direct.secs[-1] / 60]
        side = [0.0] + [s["t"] for s in stops] + [0.0]
        fixed = [True] + [bool(s.get("halt")) for s in stops] + [True]  # Start, Ziel und Zwischenziele liegen, wo sie liegen
        ends = [0] + full.legs
        over = [0.0] * (len(stops) + 2)
        for i in range(len(ends) - 1):
            more = (full.secs[ends[i + 1]] - full.secs[ends[i]]) / 60 - (marks[i + 1] - marks[i]) - side[i] - side[i + 1]
            free = [k for k in (i, i + 1) if not fixed[k]]
            for k in free:  # zwischen zwei Säulen trägt jede die Hälfte
                over[k] += more / len(free)
        return over[1:-1]

    def _prepare(self, nodes, job, key, late, safety):
        """Aufwand je Prozentpunkt: Zeit an der Säule plus Kosten, beides in Minuten."""
        w, out, cap = WEIGHT[key], [], job.veh.cap
        long = [0.0] + [h["s"] for h in job.halts if h["stay"] >= 90]  # danach ist der Akku wieder kalt
        for n in nodes:
            if n.get("halt"):
                out.append(n | {"fills": [{"table": f["base"], "point": cap / 100 / f["loss"] * f["spot"]["offer"]["ct"] / 100 * w, "span": f["span"]} for f in n["avail"]]})
                continue
            o = n["offer"]
            per_point = cap / 100 / energy.DC_LOSS * o["ct"] / 100 * w
            rate = o["time"][0][1] if o["time"] and not o["time"][0][0] else 0.0
            parked = prices.time_cost([x for x in o["time"] if x[0]], n["mins"])
            stretch = 1 + w * rate / 60
            since = max(s for s in long if s <= n["s"])
            cold = job.used(n["s"]) - job.used(since) < (job.wish.soc if since == 0 else 80) - 5
            warm = job.warm(n["kw"], job.around.sky(n["s"]).temp, None if cold else 1.0)
            out.append(n | {"table": [t * stretch + per_point * k for k, t in enumerate(n["base"])], "e_pct": safety * (n["e_km"] * 0.17 * job.veh.factor / cap * 100) + warm, "spent": n["e_km"] * 0.17 * job.veh.factor / cap * 100,
                            "penalty": n["penalty"] + w * (o["start"] + parked) + self._guessed(n, late)})
        return out

    @staticmethod
    def _terms(nodes, job, safety):
        """Was die Suche außer den Säulen braucht: Verbrauch und Fahrzeit bis zu jedem Knoten, Akkustand, Grenzen."""
        p, route = job.p, job.route
        return ([safety * job.used(n["s"]) for n in nodes] + [safety * job.used(route.metres)], [interp(route.cum, route.secs, n["s"]) / 60 for n in nodes] + [route.secs[-1] / 60], job.wish.soc,
                {"min_stop": p["min_stop_soc"], "arrival": job.wish.arrival, "max_charge": p["max_charge_soc"], "overhead": p["overhead_min"] + BOTHER, "goals": len(job.wish.pause)})

    def _search(self, nodes, job, safety, bold=False):
        """(Aufwand, Halte, knapper als gewünscht)"""
        p = job.p
        need, minutes, soc, opts = self._terms(nodes, job, safety)
        got = optimise(nodes, need, minutes, soc, opts | {"min_stop": max(3, opts["min_stop"] - 1)} if bold else opts)
        if got:
            return *got, False
        # Dann knapper ankommen
        for change in ({"min_stop": min(5, p["min_stop_soc"])}, {"min_stop": min(3, p["min_stop_soc"]), "arrival": min(job.wish.arrival, 8)}):
            got = optimise(nodes, need, minutes, soc, opts | change)
            if got:
                return *got, True
        return math.inf, None, False

    def _fit(self, job, chosen, full, relaxed, fixed=None, kwh=None):
        """Akkustände auf der echten Route. None, wenn eine Etappe nicht reicht. chosen: [(Knoten, Ladeziel, Säule am Zwischenziel)], fixed: Ladeziele von Hand. kwh: Verbrauch, wenn er schon gerechnet ist."""
        p, wish, cap = job.p, job.wish, job.veh.cap
        ends = [0] + full.legs
        pairs = [(0.0, 0.0)]
        for (n, _, _), i in zip(chosen, full.legs):
            if full.cum[i] > pairs[-1][0] + 1 and n["s"] >= pairs[-1][1]:
                pairs.append((full.cum[i], n["s"]))
        if full.metres > pairs[-1][0] + 1:
            pairs.append((full.metres, job.route.metres))
        where = None if full is job.route or kwh is not None else anchored(pairs)
        kwh = list(kwh if kwh is not None else job.kwh if where is None else profile(full, job.veh, job.around, where, starts(wish, full, [n["stay"] if n.get("halt") else 0 for n, _, _ in chosen])))
        # Vorheizen vor jeder schnellen Säule: Der Strom fließt auf den letzten 25 Minuten davor
        gone = None
        for i, (n, _, fill) in enumerate(chosen):
            a, b = ends[i], ends[i + 1]
            gone = None if gone is None else gone + (full.secs[b] - full.secs[a]) / 3600
            kw = 0 if n.get("halt") and (fill is None or fill["spot"]["ac"]) else fill["spot"]["kw"] if fill else n["kw"]
            if kw:
                warm = job.warm(kw, job.around.sky(n["s"]).temp, gone) * cap / 100
                if warm:
                    begin = max(full.secs[a], full.secs[b] - 1500)
                    span = max(1.0, full.secs[b] - begin)
                    for k in range(a + 1, len(kwh)):
                        kwh[k] += warm * (1.0 if k >= b else max(0.0, min(1.0, (full.secs[k] - begin) / span)))
                gone = 0.0
            if n.get("halt") and gone is not None:
                gone += n["stay"] / 60
        use = [(kwh[ends[i + 1]] - kwh[ends[i]]) / cap * 100 for i in range(len(ends) - 1)]
        floor = min(3, p["min_stop_soc"]) if relaxed else p["min_stop_soc"] - 1
        charging = [i for i, (n, _, fill) in enumerate(chosen) if not n.get("halt") or fill]
        halts, level, minutes, cost, times, pause, met = [], wish.soc, full.secs[-1] / 60, 0.0, [], 0.0, 0
        plain = minutes
        for i, (n, depart, fill) in enumerate(chosen):
            level -= use[i]
            if level < floor:
                return None
            came = wish.now + full.secs[ends[i + 1]] + pause * 60
            if n.get("halt"):
                pause += n["stay"]
                times.append((came, came + n["stay"] * 60))
            if i not in charging:
                halts.append(Halt(n, level, level))
                continue
            after = next((j for j in charging if j > i), None)
            needed = sum(use[i + 1:(len(use) if after is None else after + 1)]) + ((min(wish.arrival, 8) if relaxed else wish.arrival) if after is None else p["min_stop_soc"] + 1)
            base, loss = (fill["base"], fill["loss"]) if fill else (n["base"], energy.DC_LOSS)
            # Mehr als nötig lädt nur, wer an der nächsten Säule langsamer oder teurer lädt. Beim letzten Halt genau so viel wie nötig
            target = max(math.ceil(needed), math.ceil(level) + 3, 0 if after is None or fixed is not None else math.ceil(depart))
            gives = NOTHING if n.get("halt") else n["gives"]
            if len(gives) > 1 and fixed is None:  # wer hier essen will, lädt auch so lange
                span = interp(PERCENT, base, depart) - interp(PERCENT, base, max(0, level))
                stay = max(m for _, m in gives if m <= span + 2)
                target = max(target, min(100, math.ceil(interp(base, PERCENT, interp(PERCENT, base, max(0, level)) + stay))))
            if fixed and n["key"] in fixed:
                if fixed[n["key"]] < math.floor(needed) or fixed[n["key"]] <= level + 1:
                    return None
                target = fixed[n["key"]]
            if fill:
                most = math.floor(interp(base, PERCENT, interp(PERCENT, base, max(0, level)) + fill["span"]))
                if most < math.ceil(needed):
                    return None
                target = min(target, most)
            if target > 100:
                return None
            mins = max(1.0, interp(PERCENT, base, target) - interp(PERCENT, base, max(0, level)))
            met |= [g for g, m in gives if m <= mins + 1][-1]
            offer = fill["spot"]["offer"] if fill else n["offer"] if n.get("fixed") else prices.offer(job.settings, n["name"], n["kw"], came, n.get("tar") or (), n.get("land") or "DE")
            cost += prices.cost(offer, (target - level) / 100 * cap / loss, mins)
            if fill:
                minutes += 4.0
            else:
                pause += mins + p["overhead_min"]
                times.append((came, came + (mins + p["overhead_min"]) * 60))
                minutes += mins + p["overhead_min"] + BOTHER + n["penalty"]
                plain += mins + p["overhead_min"]
            halts.append(Halt(n, level, float(target), fill, math.ceil(needed)))
            level = float(target)
        if level - use[-1] < (min(3, wish.arrival) if relaxed else wish.arrival - 1):
            return None
        minutes += UNMET * (len(wish.pause) - met.bit_count())
        return Fit(job, halts, full, kwh, relaxed, minutes, cost, plain, where, times)

    @staticmethod
    def _why(nodes, job):
        soc, veh, route = job.wish.soc, job.veh, job.route
        reach = next((c for c, e in zip(route.cum, job.kwh) if e / veh.cap * 100 > soc - 3), route.metres) / 1000
        if not nodes:
            return "Entlang der Route sind keine passenden Säulen bekannt"
        if not any(soc - job.used(n["s"]) - n["e_km"] * 0.17 / veh.cap * 100 >= 5 for n in nodes):
            return f"Mit {soc:.0f} % kommst du rund {reach:.0f} km weit, das reicht nicht sicher bis zur ersten Säule am Weg. Vorher in der Nähe laden"
        return "Zwischen zwei Säulen reicht der Akku nicht"

    # ---------- Ergebnis ----------

    def _result(self, fit, found, warnings):
        job, wish, p, cap = fit.job, fit.job.wish, fit.job.p, fit.job.veh.cap
        route, kwh, spots = fit.full, fit.kwh, found.spots if found else []
        ends, where = [0] + route.legs, fit.where or (lambda s: s)
        legs, stops, halts, events, trace = [], [], [], [], []
        clock, level, charge_min, cost, exact = wish.now, wish.soc, 0.0, 0.0, True
        spent = 0.0  # Prozent seit dem letzten Laden: So weit summiert sich ein höherer Verbrauch auf
        hilly = bool(job.around.heights)
        for i in range(len(ends) - 1):
            a, b = ends[i], ends[i + 1]
            use = (kwh[b] - kwh[a]) / cap * 100
            spent += use
            leg = {"km": (route.cum[b] - route.cum[a]) / 1000, "min": (route.secs[b] - route.secs[a]) / 60, "kwh": kwh[b] - kwh[a], "soc0": level, "soc1": level - use, "low": level - use - job.doubt * spent}
            legs.append(leg)
            count = max(6, round(150 * leg["km"] * 1000 / max(1, route.metres)))
            for k in range(count + 1):
                s = route.cum[a] + (route.cum[b] - route.cum[a]) * k / count
                trace.append([round(s / 1000, 1), round(level - (interp(route.cum, kwh, s) - kwh[a]) / cap * 100, 1), round(job.around.height(where(s))) if hilly else None,
                              round((clock - wish.now + interp(route.cum, route.secs, s) - route.secs[a]) / 60, 1)])
            clock += leg["min"] * 60
            level = leg["soc1"]
            if i >= len(fit.halts):
                break
            h = fit.halts[i]
            n = h.node
            if n.get("halt"):
                fill = None
                if h.fill:
                    x = h.fill["spot"]
                    mins = interp(PERCENT, h.fill["base"], h.soc1) - interp(PERCENT, h.fill["base"], max(0, level))
                    paid = (h.soc1 - level) / 100 * cap / h.fill["loss"]
                    euro = prices.cost(x["offer"], paid, mins)
                    fill = {k: v for k, v in x.items() if k != "offer"} | {"min": mins, "kwh": paid, "cost": euro}
                    cost, spent = cost + euro, 0.0
                    exact = exact and x["sure"]
                halts.append({"name": n["spot"]["name"], "lat": n["spot"]["lat"], "lon": n["spot"]["lon"], "s": route.cum[b], "eta": clock, "leave": clock + n["stay"] * 60, "stay": n["stay"],
                              "soc0": level, "soc1": h.soc1, "low": leg["low"], "fill": fill, "spots": [{k: v for k, v in x.items() if k != "offer"} for x in n["near"][:4]]})
                events.append(["halt", len(halts) - 1])
                clock += n["stay"] * 60
                level = h.soc1
                continue
            land, target = n.get("land") or "DE", h.soc1
            mins = max(1.0, interp(PERCENT, n["base"], target) - interp(PERCENT, n["base"], max(0, level)))
            paid = (target - level) / 100 * cap / energy.DC_LOSS
            offer = prices.offer(job.settings, n["name"], n["kw"], clock, n.get("tar") or (), land)
            euro = prices.cost(offer, paid, mins)
            shown = hours.during(n["name"], n["times"], clock, mins, land)
            stops.append({
                "id": n["id"], "key": n["key"], "leg": n["leg"], "name": n["name"], "title": n.get("title", ""), "addr": n.get("addr") or f"Bei Kilometer {route.cum[b] / 1000:.0f}", "lat": n["lat"], "lon": n["lon"],
                "kw": n["kw"], "count": n["count"], "s": route.cum[b], "soc0": level, "soc1": target, "low": leg["low"], "need": h.need, "min": mins, "kwh": paid, "cost": euro,
                "ct": offer["ct"], "lo": offer["lo"], "ct_label": offer["how"], "ct_kind": offer["kind"], "ct_exact": offer["sure"], "fee": prices.fee_text(offer), "spot": offer["spot"],
                "hours": shown[1], "open": shown[0], "avail_id": n.get("avail_id"), "src": n.get("src"), "land": land, "ac": False, "st": n.get("st"), "avail": n["state"], "crowd": self.crowd.outlook(n, clock, time.time()) if self.crowd else None,
                "note": "Kabel an älteren Säulen sind kurz, evtl. quer parken" if any(k in n["name"].lower() for k in QUIRKS) else "",
                "pause": self.pause.tell(n, clock, job.wish.pause) if job.wish.pause else None,
                "eta": clock, "leave": clock + (mins + p["overhead_min"]) * 60, "plan_b": self._rescue(n, level, spots, job), "alts": self._alternatives(n, spots, fit)})
            events.append(["stop", len(stops) - 1])
            clock += (mins + p["overhead_min"]) * 60
            charge_min += mins + p["overhead_min"]
            cost += euro
            exact = exact and offer["sure"]
            level, spent = target, 0.0
        drive, km, sky = route.secs[-1] / 60, route.metres / 1000, job.sky
        maybe = [s["name"] for s in stops if s["open"] == hours.MAYBE]
        # Zur Navigation: bis zum ersten Zwischenziel. Auf einem anderen Weg als dem üblichen lenkt ein Punkt darauf Google dorthin
        until = halts[0]["s"] if halts else route.metres
        way = [(s["s"], s) for s in stops if s["s"] <= until]
        steer = job.shape if job.shape and not any(job.aside(s) > 2000 for s in stops) else None
        if steer:
            way.append((steer["s"], steer))
        way = [x for _, x in sorted(way, key=lambda x: x[0])]
        up = sum(max(0.0, b - a) for a, b in zip(job.around.heights, job.around.heights[1:]))
        plan = {
            "id": secrets.token_urlsafe(9), "ts": int(wish.now), "tight": bool(fit.relaxed), "from": wish.start, "to": wish.dest, "soc": round(wish.soc, 1), "arrival_target": wish.arrival, "arrival_asked": job.asked or wish.arrival,
            "arrival_soc": level, "low": legs[-1]["low"], "km": km, "drive_min": drive, "charge_min": charge_min, "total_min": drive + charge_min, "stay_min": sum(h["stay"] for h in halts), "eta": clock,
            "kwh": kwh[-1], "per100": kwh[-1] / km * 100, "cost": cost, "cost_exact": exact, "legs": legs, "stops": stops, "halts": halts, "events": events,
            "weather": {"temp": round(sky.temp, 1), "wind": round(sky.wind * 3.6), "rain": sky.rain, "known": sky.known, "span": [round(min(w.temp for w in job.around.skies)), round(max(w.temp for w in job.around.skies))]},
            "climb": {"up": round(up), "low": round(min(job.around.heights)), "high": round(max(job.around.heights))} if hilly else None,
            "factor": round(job.veh.factor, 3), "doubt": round(job.doubt, 2), "source": {"route": route.source, "stations": found.source if found else "", "delay_min": round(route.delay / 60)},
            "warnings": warnings + ([f"Bei {words(maybe)} hat der Laden dann zu, die Säule ist evtl. aus"] if maybe else []) + list(self.providers.notes.values()),
            "road": job.road if job.kind else route.via or job.road, "extras": list(job.route.notes), "kind": job.kind, "cruise": route.cruise or job.route.cruise or wish.cruise,
            "wish": {"via": wish.via, "load": wish.load, "cruise": wish.cruise if job.kind != "slow" else job.route.cruise, "avoid": ["motorways"] if job.kind == "land" else list(wish.avoid), "pause": list(wish.pause)},
            "steer": steer, "gmaps": gmaps(way, halts[0] if halts else wish.dest, "highways" if job.kind == "land" or "motorways" in wish.avoid else ""), "line": encode(simplify(route.points, 30)), "trace": trace,
        }
        plan["_track"] = self._track(route, kwh, job.veh)
        return plan

    @staticmethod
    def _track(route, kwh, veh):
        """Ausgedünnte Strecke für die Überwachung während der Fahrt."""
        keep = simplify(route.points, 15)
        pick = []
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
                "secs": [round(route.secs[i], 1) for i in pick], "cap": veh.cap, "roads": [[n, round(a), round(b)] for n, a, b in route.roads if n]}

    @staticmethod
    def _short(n):
        return {"id": n["key"], "name": n["name"], "addr": n.get("addr", ""), "lat": n["lat"], "lon": n["lon"], "kw": n["kw"], "count": n["count"], "ct": n["ct"], "ct_exact": n["offer"]["sure"], "how": n["offer"]["how"], "kind": n["offer"]["kind"], "avail": n["state"]}

    def _alternatives(self, station, spots, fit):
        """Gute Säulen in der Nähe eines Stopps, falls er nicht passt."""
        taken = {h.node["key"] for h in fit.halts}
        near = [n for n in spots if n["leg"] == station["leg"] and n["key"] not in taken and not n["why"] and abs(n["s"] - station["s"]) < 35_000]
        near.sort(key=lambda n: abs(n["s"] - station["s"]) / 6000 + n["score"]["balanced"])
        return [self._short(n) | {"delta_km": round((n["s"] - station["s"]) / 1000), "detour_min": round(n["t"] * 2)} for n in near[:6]]

    def _rescue(self, station, level, spots, job):
        """Plan B: die beste andere Säule, die mit dem Akkustand bei der Ankunft sicher erreichbar ist."""
        here, best = (station["lat"], station["lon"]), None
        for n in spots:
            if n["id"] == station["id"] or n["why"] not in ("", "Filter", "zu langsam") or abs(n["s"] - station["s"]) > 45_000 and n["leg"] == station["leg"]:
                continue
            km = dist(here, (n["lat"], n["lon"])) * 1.35 / 1000
            left = level - km * 0.18 * job.veh.factor / job.veh.cap * 100
            if left < 3:
                continue
            score = km + n["ct"] / 12 + (5 if n["count"] < 2 else 0) + (8 if n["kw"] < SLOW_KW else 0) + (4 if n["state"] and not n["state"]["free"] else 0)
            if best is None or score < best[0]:
                best = score, n, km, left
        return self._short(best[1]) | {"km": round(best[2], 1), "soc": round(best[3])} if best else None

    async def adjust(self, plan_id, targets):
        """Ladeziele von Hand: {Säule: Prozent}. Dieselben Halte, neu gerechnet."""
        if plan_id not in self.memo:
            raise PlanError("Der Plan ist abgelaufen. Bitte neu berechnen")
        fit, found = self.memo[plan_id]
        fixed = {h.node["key"]: float(targets[h.node["key"]]) for h in fit.halts if h.node["key"] in targets}
        new = await asyncio.to_thread(self._fit, fit.job, [(h.node, h.soc1, h.fill) for h in fit.halts], fit.full, fit.relaxed, fixed)
        if new is None:
            raise PlanError("Damit reicht es nicht bis zum nächsten Halt")
        plan = self._result(new, found, [])
        self._keep(plan["id"], new, found)
        return plan


def once(route):
    """Strecke ohne Etappen, die auf demselben Weg zurückführen: Dort stehen dieselben Säulen."""
    if len(route.legs) < 2:
        return route
    keep, begin = [], 0
    for end in route.legs:
        seen = False
        if keep:
            probe = [at(route.points[begin:end + 1], [c - route.cum[begin] for c in route.cum[begin:end + 1]], (route.cum[end] - route.cum[begin]) * k / 14) for k in range(15)]
            old = [p for a, b in keep for p in simplify(route.points[a:b + 1], 60)]
            cum = cumulative(old)
            seen = sum(project(p, old, cum)[1] < 1500 for p in probe) >= 14
        if not seen:
            keep.append((begin, end))
        begin = end
    if len(keep) == len(route.legs):
        return route
    points = [p for a, b in keep for p in route.points[a:b + 1]]
    return replace(route, points=points, cum=cumulative(points), secs=[], kmh=[], legs=[len(points) - 1], highway=[], flow=[], limit=[])


def hm(ts):
    return dt.datetime.fromtimestamp(ts, hours.TZ).strftime("%H:%M")
