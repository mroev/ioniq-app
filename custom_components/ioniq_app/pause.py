"""Pausenwünsche: Was es rund um die Säulen am Weg gibt. Einmal aus OpenStreetMap geholt, bleibt es wochenlang gespeichert."""

import asyncio
import datetime as dt
import json
import logging
import time

from . import hours
from .geo import dist
from .providers import ProviderError, read

LOG = logging.getLogger(__name__)
REACH_M = 350            # weiter läuft an der Ladesäule kaum jemand
GRID = 3                 # Nachkommastellen: Säulen im selben Gewerbegebiet teilen sich eine Abfrage
KEEP_S = 45 * 86400
AGAIN_S = 600            # so lange nach einem Ausfall nicht noch einmal fragen
SPOTS = 30               # so viele Orte je Abfrage, höchstens zwei Abfragen gleichzeitig
PATIENCE_S = 12.0
LATE = "Was es rund um die Säulen gibt, wird noch geholt. In einer Minute noch einmal planen, dann zählt dein Pausenwunsch voll"
DOWN = "Was es rund um die Säulen gibt, ließ sich gerade nicht abfragen, dein Pausenwunsch zählt deshalb kaum"
NO_WC_MIN = 3.0          # so viele Minuten zählt es, wenn ein Stopp kein WC hat, obwohl es schon anderswo eins gibt

KIND = {"toilets": "WC", "restaurant": "Restaurant", "fast_food": "Imbiss", "cafe": "Café", "supermarket": "Supermarkt", "convenience": "Laden", "bakery": "Bäcker", "fuel": "Tankstelle", "services": "Raststätte", "rest_area": "Rastplatz"}
# Was einen Wunsch erfüllt, das Passendste zuerst. Wo man essen kann, gibt es auch ein WC
MEETS = {"wc": ("WC", "Raststätte", "Restaurant", "Imbiss", "Café", "Tankstelle", "Rastplatz"), "food": ("Raststätte", "Restaurant", "Imbiss", "Bäcker", "Café"), "shop": ("Supermarkt", "Laden")}
WISHES = {"wc": "WC", "food": "Essen", "shop": "Einkauf"}
TAKES = {"wc": 0, "shop": 10, "food": 15}  # so lange dauert die Ladung mindestens, damit die Pause dafür reicht
MARKETS = ("lidl", "aldi", "kaufland", "rewe", "edeka", "netto", "penny", "marktkauf", "famila", "combi", "globus", "real", "tegut")


def spot(place):
    return f"{place['lat']:.{GRID}f},{place['lon']:.{GRID}f}"


def query(spots):
    """Eine Abfrage für alle Orte auf einmal."""
    names = "|".join(KIND)
    parts = "".join(f'nwr(around:{REACH_M + 70},{s})[~"^(amenity|shop|highway)$"~"^({names})$"];' for s in spots)
    return f"[out:json][timeout:20];({parts});out center tags;"


def parse(data):
    out = []
    for e in data.get("elements") or []:
        t = e.get("tags") or {}
        lat, lon = e.get("lat") or (e.get("center") or {}).get("lat"), e.get("lon") or (e.get("center") or {}).get("lon")
        kind = next((KIND[t[k]] for k in ("highway", "shop", "amenity") if t.get(k) in KIND), None)
        if lat is not None and kind and t.get("access") not in ("private", "no"):
            out.append({"name": (t.get("name") or t.get("brand") or kind)[:40], "kind": kind, "lat": round(lat, 5), "lon": round(lon, 5), "hours": (t.get("opening_hours") or "")[:120]})
    return out


def is_open(place, when, land="DE"):
    """Hat das eine Viertelstunde lang offen? Ohne Angabe gilt es als offen, außer bei Supermärkten: Die haben nachts und an Feiertagen zu."""
    times = hours.from_osm(place.get("hours"))
    if land == "DE" and place["kind"] in ("Supermarkt", "Laden"):
        local = dt.datetime.fromtimestamp(when, hours.TZ)
        usual, minute = hours.store_hours(local.date()), local.hour * 60 + local.minute
        if times != hours.ALWAYS and (usual is None or not times and not usual[0] <= minute < usual[1] - 15):
            return False
    return hours.during("", times, when, 15)[0] == hours.OPEN


class Pause:
    """Kennt die Umgebung der Säulen und sagt, ob ein Halt dort die Wünsche erfüllt."""

    def __init__(self, store, providers):
        self.store, self.providers = store, providers
        self.known, self.failed, self._lock, self._late = {}, 0.0, asyncio.Lock(), None

    async def load(self, places):
        """Umgebung dieser Säulen bereitlegen. Rückgabe: was dem Nutzer zu sagen ist, wenn es nicht klappt, sonst ein leerer Text."""
        async with self._lock:
            missing = self._missing(places)
            if not missing:
                return ""
            if self._late and not self._late.done():
                return LATE
            if time.time() - self.failed < AGAIN_S:
                return DOWN
            job = asyncio.gather(*(self._fetch(missing[k:k + SPOTS]) for k in (0, SPOTS) if missing[k:]))
            try:
                return "" if all(await asyncio.wait_for(asyncio.shield(job), PATIENCE_S)) else DOWN
            except TimeoutError:  # die Antwort kommt dann dem nächsten Plan zugute
                self._late = job
                return LATE

    def _missing(self, places):
        spots = list(dict.fromkeys(spot(p) for p in places))
        for s in [s for s in spots if s not in self.known]:
            row = self.store.rows("SELECT data FROM pause WHERE spot = ? AND ts > ?", (s, int(time.time() - KEEP_S)))
            if row:
                self.known[s] = json.loads(row[0]["data"])
        return [s for s in spots if s not in self.known]

    async def _fetch(self, spots):
        try:
            found = read(parse, await self.providers.overpass(query(spots)))
        except ProviderError as e:
            LOG.info("Umgebung der Säulen: %s", e)
            self.failed = time.time()
            return False
        while len(self.known) > 3000:
            self.known.pop(next(iter(self.known)))
        for s in spots:
            here = tuple(float(x) for x in s.split(","))
            near = [x for x in found if dist(here, (x["lat"], x["lon"])) < REACH_M + 150]
            self.known[s] = near
            self.store.run("INSERT OR REPLACE INTO pause VALUES(?,?,?)", (s, int(time.time()), json.dumps(near, ensure_ascii=False)))
        return True

    def at(self, place, when, wishes):
        """Zu jedem Wunsch das Nächste, was dann offen hat: {Wunsch: {name, kind, m} oder None}. Fehlt ein Wunsch, ist darüber nichts bekannt."""
        near, land, out = self.known.get(spot(place)), place.get("land") or "DE", {}
        if near is None:  # ein Supermarkt sagt es schon mit seinem Namen
            market = {"name": place["name"], "kind": "Supermarkt"}
            return {"shop": market | {"m": 0}} if "shop" in wishes and place["name"].lower().startswith(MARKETS) and is_open(market, when, land) else {}
        for w in wishes:
            fits = []
            for x in near:
                m = round(dist((place["lat"], place["lon"]), (x["lat"], x["lon"])))
                if x["kind"] in MEETS[w] and m <= REACH_M and is_open(x, when, land):
                    fits.append({"name": x["name"], "kind": x["kind"], "m": m})
            out[w] = min(fits, key=lambda x: x["m"] + 60 * MEETS[w].index(x["kind"]), default=None)  # ein echtes WC darf etwas weiter weg sein als das der Tankstelle
        if out.get("food") and out.get("wc") and out["wc"]["kind"] != "WC":  # wer dort isst, geht auch dort
            out["wc"] = out["food"]
        return out

    def weigh(self, place, when, wishes):
        """([(erfüllte Wünsche als Bitmuster, so viele Minuten muss die Ladung dafür dauern)], Minuten Abzug)"""
        got = self.at(place, when, wishes)
        out = {0: 0}
        for stay in sorted({TAKES[w] for w in wishes}):
            out.setdefault(sum(1 << k for k, w in enumerate(wishes) if got.get(w) and TAKES[w] <= stay), stay)
        return tuple(out.items()), NO_WC_MIN if "wc" in got and not got["wc"] else 0.0

    def tell(self, place, when, wishes):
        """Für die Anzeige am Stopp: was es dort gibt."""
        got = self.at(place, when, wishes)
        return {"near": list({(x["name"], x["m"]): x for x in got.values() if x}.values()), "meets": [w for w in wishes if got.get(w)]} if got else None
