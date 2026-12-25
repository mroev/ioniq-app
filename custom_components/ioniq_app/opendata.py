"""Ladesäulen mit Preis und Belegung aus offenen Daten, ohne Schlüssel.

Deutschland: Open ChargePoint DataBase von MobiData BW, Lizenz dl-de/by-2-0, alle meldenden Betreiber bundesweit.
Niederlande: NDW, CC0.

Die Karte ist in Kacheln von etwa 11 mal 10 km geteilt. Geholt wird nur, was gebraucht wird, und jede Kachel bleibt auf der
Platte: Antwortet ein Dienst nicht, rechnet der Planer mit dem letzten Stand.
"""

import asyncio
import json
import logging
import math
import os
import sqlite3
import threading
import time
import zlib
from collections import OrderedDict
from pathlib import Path

from . import hours, prices
from .crowd import Crowd
from .geo import at, dist

LOG = logging.getLogger("ioniq.opendata")
DE = "https://api.mobidata-bw.de/ocpdb/api/public/ocpi/3.0/"
NL = "https://dotnl.ndw.nu/api/rest/geojson/dynamic-road-status/charge-point-data/v1/features"
NL_TARIFFS = "https://opendata.ndw.nu/charging_point_tariffs_ocpi.json.gz"
CREDIT = "MobiData BW (dl-de/by-2-0), NDW (CC0)"
CCS = "IEC_62196_T2_COMBO"
TILE_LAT, TILE_LON = 0.1, 0.15
LANDS = {"DE": (47.2, 55.1, 5.8, 15.1), "NL": (50.7, 53.6, 3.3, 7.25)}
WORKERS = {"DE": 3, "NL": 2}       # die deutsche Datenbank lehnt mehr als drei Anfragen zugleich ab
PAUSE = {"DE": 0.0, "NL": 0.15}
PATIENCE_S = 2.5
FULL = {"DE": 500, "NL": 1000}     # so viele Treffer liefert eine Antwort höchstens
FAR_S = 3 * 3600                   # so alt darf die Belegung an Säulen sein, die erst in Stunden dran sind
KEEP_S = 30 * 86400                # so alte Kacheln helfen noch, wenn der Dienst schweigt
TARIFFS_S = {"DE": 12 * 3600, "NL": 3 * 86400}
DC_FROM = 40                       # kW, darunter lohnt sich Gleichstrom nicht
FREE = {"AVAILABLE"}
BUSY = {"CHARGING", "BLOCKED", "RESERVED"}
DOWN = {"INOPERATIVE", "OUTOFORDER", "REMOVED"}
LAST = ("datex2_e_clearing_net",)  # meldet auch Säulen, die der Betreiber selbst schon meldet
TRUCKS = ("milence",)
SCHEMA = """
CREATE TABLE IF NOT EXISTS tiles(key TEXT PRIMARY KEY, ts INTEGER, data TEXT);
CREATE TABLE IF NOT EXISTS tariffs(land TEXT, id TEXT, data TEXT, PRIMARY KEY(land, id)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT);
"""


# ---------- Kacheln ----------

def tile(lat, lon):
    return math.floor(round(lat / TILE_LAT, 6)), math.floor(round(lon / TILE_LON, 6))


def bounds(i, j):
    return i * TILE_LAT, (i + 1) * TILE_LAT, j * TILE_LON, (j + 1) * TILE_LON


def around(lat, lon, metres):
    """Kacheln, die einen Umkreis berühren."""
    dy = metres / 111_000
    dx = metres / (111_000 * math.cos(math.radians(lat)))
    (a, b), (c, d) = tile(lat - dy, lon - dx), tile(lat + dy, lon + dx)
    return {(i, j) for i in range(a, c + 1) for j in range(b, d + 1)}


def corridor(points, cum, metres, until=float("inf")):
    """Kacheln entlang einer Strecke, in Fahrtrichtung geordnet. until: nur die ersten Meter."""
    out = OrderedDict()
    for k in range(int(min(until, cum[-1]) // 1500) + 2):
        p = at(points, cum, k * 1500.0)
        for t in sorted(around(p[0], p[1], metres)):
            out.setdefault(t)
    return list(out)


def lands(i, j):
    a, b, c, d = bounds(i, j)
    return [land for land, (la0, la1, lo0, lo1) in LANDS.items() if b > la0 and a < la1 and d > lo0 and c < lo1]


class Countries:
    """Zu welchem Land ein Punkt gehört, grob nach der mitgelieferten Übersichtskarte."""

    def __init__(self):
        self.shapes = None

    def load(self):
        path = Path(__file__).parent / "web" / "vendor" / "basemap.json"
        shapes = []
        try:
            for f in json.loads(path.read_text(encoding="utf-8"))["features"]:
                g = f["geometry"]
                shapes.append([p[0] for p in (g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]])])
        except (OSError, ValueError, KeyError):
            pass
        self.shapes = {}
        for land, (lat, lon) in {"DE": (51.3, 10.0), "NL": (52.1, 5.6)}.items():
            self.shapes[land] = next((s for s in shapes if any(_inside(ring, lat, lon) for ring in s)), [])

    def at(self, lat, lon):
        if self.shapes is None:
            self.load()
        return next((land for land, rings in self.shapes.items() if any(_inside(r, lat, lon) for r in rings)), "")


def _inside(ring, lat, lon):
    hit = False
    for (x0, y0), (x1, y1) in zip(ring, ring[1:]):
        if (y0 > lat) != (y1 > lat) and lon < (x1 - x0) * (lat - y0) / (y1 - y0) + x0:
            hit = not hit
    return hit


COUNTRIES = Countries()


# ---------- Auswertung ----------

def _kw(watt):
    kw = float(watt or 0) / 1000
    return round(kw / 1000 if kw > 1000 else kw, 1)


def _town(text):
    return " ".join(str(text or "").split())


def points_de(items):
    """Jeder Ladepunkt einzeln: Ort, Betreiber, Leistung, Zustand, Tarife."""
    for l in items:
        at = l.get("coordinates") or {}
        lat, lon = at.get("latitude"), at.get("longitude")
        if lat is None or lon is None:
            continue
        source = l.get("source") or ""
        place = {"ref": str(l.get("id")), "lat": round(float(lat), 5), "lon": round(float(lon), 5), "op": (l.get("operator") or {}).get("name") or l.get("name") or "",
                 "title": _town(l.get("name"))[:60], "addr": ", ".join(x for x in (_town(l.get("address")), _town(l.get("city"))) if x)[:100],
                 "hours": hours.from_ocpi(l.get("opening_times")), "late": source in LAST}
        for pool in l.get("charging_pool") or []:
            for e in pool.get("evses") or []:
                cs = e.get("connectors") or []
                dc = [c for c in cs if c.get("standard") == CCS]
                ac = [c for c in cs if str(c.get("power_type", "")).startswith("AC") and "T2" in str(c.get("standard")) and c.get("standard") != CCS]
                for kind, found in (("dc", dc), ("ac", ac)):
                    if not found:
                        continue
                    c = max(found, key=lambda x: float(x.get("max_electric_power") or 0))
                    yield place | {"kind": kind, "kw": _kw(c.get("max_electric_power")), "n": 1, "evse": "".join(x for x in str(e.get("evse_id") or e.get("uid")) if x.isalnum()).upper(),
                                   "state": e.get("status") or "", "tar": sorted({f"{source}|{t}" for t in c.get("tariff_ids") or []})}
                    break


def points_nl(features):
    for f in features:
        p, at = f.get("properties") or {}, (f.get("geometry") or {}).get("coordinates") or []
        if len(at) < 2:
            continue
        party = p.get("cpo_id") or ""
        place = {"ref": str(f.get("id")), "lat": round(float(at[1]), 5), "lon": round(float(at[0]), 5), "op": p.get("operator_name") or p.get("owner_name") or party,
                 "title": "", "addr": _town(p.get("address"))[:100], "hours": None, "late": False}
        for k, a in enumerate(p.get("availabilities") or []):
            dc = a.get("connector_type") == CCS
            if not dc and not (str(a.get("power_type", "")).startswith("AC") and "T2" in str(a.get("connector_type"))):
                continue
            total, free = int(a.get("total") or 0), int(a.get("available") or 0)
            if total < 1:
                continue
            for state, n in (("AVAILABLE", min(free, total)), ("CHARGING", max(0, total - free))):
                if n:
                    yield place | {"kind": "dc" if dc else "ac", "kw": _kw(a.get("power_max")), "n": n, "evse": f"{f.get('id')}#{k}{state}", "state": state,
                                   "tar": sorted({f"{party}|{t}" for t in a.get("tariff_ids") or []})}


def sites(points, land, brand, now):
    """Ladepunkte desselben Betreibers am selben Platz zu einer Säule zusammenfassen."""
    groups = []
    for p in sorted(points, key=lambda x: (x["late"], x["ref"])):
        name = brand(p["op"])
        if not name or name.lower().startswith(TRUCKS) or p["kw"] <= 0:
            continue
        kind = "ac" if p["kind"] == "ac" or p["kw"] < DC_FROM else "dc"
        for g in groups:
            if g["kind"] == kind and g["name"].lower() == name.lower() and dist((g["lat"], g["lon"]), (p["lat"], p["lon"])) < 120:
                break
        else:
            g = {"kind": kind, "name": name, "lat": p["lat"], "lon": p["lon"], "first": p, "evses": {}}
            groups.append(g)
        old = g["evses"].get(p["evse"])
        if old is None:
            if p["late"] and any(not x["late"] for x in g["evses"].values()):
                continue  # dieselbe Säule noch einmal über eine zweite Meldestelle
            g["evses"][p["evse"]] = p
        elif not old["tar"] and p["tar"]:
            old["tar"] = p["tar"]
    out = []
    for g in groups:
        evses, first = list(g["evses"].values()), g["first"]
        top = max(e["kw"] for e in evses)
        use = [e for e in evses if e["kw"] >= min(top * 0.6, 110)]  # mehr als 100 kW nimmt das Auto nicht, langsame Punkte daneben zählen nicht mit
        plugs = {}
        for e in evses:
            plugs[e["kw"]] = plugs.get(e["kw"], 0) + e["n"]
        n = {k: sum(e["n"] for e in use if e["state"] in s) for k, s in (("free", FREE), ("busy", BUSY), ("down", DOWN))}
        out.append({
            "id": f"{land.lower()}{first['ref']}{'a' if g['kind'] == 'ac' else ''}", "name": name_cut(g["name"]), "title": first["title"] if first["title"].lower() != g["name"].lower() else "",
            "addr": first["addr"], "lat": g["lat"], "lon": g["lon"], "land": land, "ac": g["kind"] == "ac", "kw": top, "count": sum(e["n"] for e in use),
            "plugs": sorted(([k, v] for k, v in plugs.items()), reverse=True), "groups": _unique(e["tar"] for e in use if e["tar"]),
            "times": next((e["hours"] for e in evses if e["hours"]), None), **n, "st": int(now), "src": "open"})
    return out


def name_cut(name):
    return name[:60]


def _unique(rows):
    out = []
    for r in rows:
        if r not in out:
            out.append(r)
    return out


def avail(site):
    """Belegung für die Anzeige, None wenn der Betreiber nichts meldet."""
    free, busy, down = (site.get(k, 0) for k in ("free", "busy", "down"))
    if not free and not busy and down < site["count"]:
        return None
    return {"free": site["free"], "total": site["count"], "down": site["down"], "ts": site.get("st")}


# ---------- Dienst ----------

class OpenData:
    def __init__(self, http, path, brand, clock=time.time):
        self.http, self.path, self.brand, self.clock = http, path, brand, clock
        if path != ":memory:":
            os.makedirs(os.path.dirname(path), exist_ok=True)
        self.db = sqlite3.connect(path, isolation_level=None, check_same_thread=False)
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("PRAGMA synchronous=NORMAL")
        self.db.executescript(SCHEMA)
        self.crowd = Crowd(self.db)
        self.memory = OrderedDict()   # Schlüssel -> (Zeit, Säulen)
        self.known = {}               # Tarif -> Preis
        self.gate = {land: asyncio.Semaphore(n) for land, n in WORKERS.items()}
        self.running = {}             # laufende Kacheln, damit niemand doppelt fragt
        self.jobs = set()
        self.locks = {land: asyncio.Lock() for land in LANDS}
        self.pen = threading.Lock()   # Preislisten schreibt immer nur einer
        self.trouble = {}             # Land -> Text

    def close(self):
        self.db.close()

    def meta(self, key, value=None):
        if value is not None:
            self.db.execute("INSERT INTO meta VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", (key, json.dumps(value)))
            return value
        row = self.db.execute("SELECT value FROM meta WHERE key=?", (key,)).fetchone()
        return json.loads(row[0]) if row else None

    # ---------- Säulen ----------

    def _stored(self, key):
        got = self.memory.get(key)
        if got is None:
            row = self.db.execute("SELECT ts, data FROM tiles WHERE key=?", (key,)).fetchone()
            if row is None or self.clock() - row[0] > KEEP_S:
                return None
            got = self.memory[key] = (row[0], json.loads(row[1]))
        self.memory.move_to_end(key)
        while len(self.memory) > 600:
            self.memory.popitem(last=False)
        return got

    def fast_in(self, t, kw=100):
        """Stehen in der Kachel Schnelllader? Unbekannte Kacheln zählen mit."""
        got = [self._stored(f"{land}:{t[0]}:{t[1]}") for land in lands(*t)]
        return any(g is None or any(not s["ac"] and s["kw"] >= kw for s in g[1]) for g in got)

    def stored(self, lat, lon, metres):
        """Schon bekannte Säulen rund um einen Punkt, ohne Anfrage."""
        out = []
        for i, j in around(lat, lon, metres):
            for land in lands(i, j):
                got = self._stored(f"{land}:{i}:{j}")
                out += [s for s in got[1] if dist((lat, lon), (s["lat"], s["lon"])) <= metres] if got else []
        return out

    async def _ask(self, land, box, depth=0):
        """Rohdaten für ein Rechteck. Volle Antworten werden geviertelt."""
        la0, la1, lo0, lo1 = box
        if land == "DE":
            url, wait, params = DE + "locations", 25, {
                "limit": FULL["DE"], "exclude_source_uid": "bnetza_api", "lat_min": f"{la0:.4f}", "lat_max": f"{la1:.4f}", "lon_min": f"{lo0:.4f}", "lon_max": f"{lo1:.4f}"}
        else:
            url, wait, params = NL, 15, {"bbox": f"{lo0:.4f},{la0:.4f},{lo1:.4f},{la1:.4f}"}
        for attempt in range(3):
            try:
                async with self.gate[land]:
                    data = await self.http.json("GET", url, timeout=wait, polite=PAUSE[land], params=params)
                break
            except Exception as e:  # noqa: BLE001 - beide Dienste bremsen schnelle Folgen aus
                if attempt == 2 or "429" not in str(e):
                    raise
                await asyncio.sleep(2 + 2 * attempt)
        if land == "DE":
            found = data.get("items") or []
            more = int(data.get("total_count") or 0) > len(found)
        else:
            found = data.get("features") or []
            more = len(found) >= FULL["NL"]
        if more and depth < 4:
            found = []
            mla, mlo = (la0 + la1) / 2, (lo0 + lo1) / 2
            for part in ((la0, mla, lo0, mlo), (la0, mla, mlo, lo1), (mla, la1, lo0, mlo), (mla, la1, mlo, lo1)):
                found += await self._ask(land, part, depth + 1)
        return found

    def _parse(self, land, raw):
        seen, unique = set(), []
        for r in raw:
            if r.get("id") not in seen:
                seen.add(r.get("id"))
                unique.append(r)
        return sites((points_de if land == "DE" else points_nl)(unique), land, self.brand, self.clock())

    async def _load(self, land, i, j):
        key = f"{land}:{i}:{j}"
        found = self._parse(land, await self._ask(land, bounds(i, j)))
        now = int(self.clock())
        self.memory[key] = (now, found)
        self.crowd.learn(found, now)
        self.db.execute("INSERT INTO tiles VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET ts=excluded.ts, data=excluded.data", (key, now, json.dumps(found, ensure_ascii=False)))
        self.trouble.pop(land, None)

    async def tiles(self, wanted, fresh=1200, budget=12.0, soon=None):
        """Säulen in den Kacheln. Rückgabe: (Säulen, Anteil der Kacheln mit Daten).

        Was älter als fresh Sekunden ist, wird neu geholt. Auf fehlende Kacheln wartet der Aufruf höchstens budget Sekunden,
        auf aufgefrischte nur kurz. Der Rest lädt im Hintergrund weiter. soon: Kacheln, deren Belegung bald zählt, die
        übrigen dürfen älter sein."""
        now, missing, stale, keys = self.clock(), [], [], []
        for i, j in wanted if soon is None else sorted(wanted, key=lambda t: t not in soon):
            for land in lands(i, j):
                key = f"{land}:{i}:{j}"
                keys.append(key)
                got = self._stored(key)
                if got and now - got[0] <= (fresh if soon is None or (i, j) in soon else max(fresh, FAR_S)):
                    continue
                if key not in self.running:
                    task = asyncio.create_task(self._load(land, i, j))
                    task.add_done_callback(lambda t, k=key, l=land: self._done(k, l, t))
                    self.running[key] = task
                (stale if got else missing).append(self.running[key])
        begun = time.monotonic()
        if missing:
            await asyncio.wait(missing, timeout=budget)
        if stale:
            await asyncio.wait(stale, timeout=max(0.05, min(budget, PATIENCE_S) - (time.monotonic() - begun)))
        have = [self._stored(k) for k in keys]
        found = [s for got in have if got for s in got[1]]
        return found, (sum(1 for got in have if got) / len(keys) if keys else 0.0)

    def _done(self, key, land, task):
        self.running.pop(key, None)
        if task.cancelled():
            return
        error = task.exception()
        if error:
            if self.trouble.get(land) != str(error):
                LOG.warning("Ladesäulen %s: %s", land, error)
            self.trouble[land] = str(error)

    async def along(self, points, cum, metres, fresh=1200, budget=12.0):
        """Säulen in einem Streifen um die Strecke samt Preislisten."""
        soon = set(corridor(points, cum, metres, 150_000))
        return await self.area(corridor(points, cum, metres), fresh, budget, soon)

    async def area(self, wanted, fresh=1200, budget=12.0, soon=None):
        """Säulen in den Kacheln samt Preislisten."""
        lists = {land: self._keep(self.tariffs(land)) for land in sorted({x for t in wanted for x in lands(*t)})}
        found, share = await self.tiles(wanted, fresh, budget, soon)
        first = [task for land, task in lists.items() if not self.meta(f"tariffs_{land}")]
        if first and found:  # ohne eine einzige Preisliste lohnt sich kurzes Warten, die niederländische ist groß
            await asyncio.wait(first, timeout=12)
        return found, share

    def fetch_later(self, lat, lon, metres=400, fresh=86_400):
        """Eine Umgebung im Hintergrund holen, höchstens einmal am Tag."""

        try:
            asyncio.get_running_loop()
        except RuntimeError:
            return
        self._keep(self.area(sorted(around(lat, lon, metres)), fresh, 60))

    def _keep(self, job):
        task = asyncio.create_task(job)
        self.jobs.add(task)
        task.add_done_callback(self.jobs.discard)
        return task

    async def look(self, site):
        """Aktueller Zustand einer einzelnen Säule."""
        box = (site["lat"] - 0.0015, site["lat"] + 0.0015, site["lon"] - 0.0022, site["lon"] + 0.0022)
        found = self._parse(site["land"], await self._ask(site["land"], box, depth=4))
        same = [s for s in found if s["name"] == site["name"] and s["ac"] == bool(site.get("ac"))]
        return min(same, key=lambda s: dist((s["lat"], s["lon"]), (site["lat"], site["lon"])), default=None)

    # ---------- Tarife ----------

    async def tariffs(self, land, force=False):
        """Preislisten nachladen, wenn sie zu alt sind."""
        async with self.locks[land]:
            last = self.meta(f"tariffs_{land}") or 0
            if not force and self.clock() - last < TARIFFS_S[land]:
                return False
            tried = self.meta(f"tried_{land}") or 0
            if not force and self.clock() - tried < 900:  # nach einem Fehler nicht dauernd neu versuchen
                return False
            self.meta(f"tried_{land}", int(self.clock()))
            try:
                n = await (self._tariffs_de() if land == "DE" else self._tariffs_nl())
            except Exception as e:  # noqa: BLE001 - ohne Preisliste geht es mit App-Preisen weiter
                LOG.warning("Preise %s: %s", land, e)
                self.trouble[land] = str(e)
                return False
            if n:
                self.meta(f"tariffs_{land}", int(self.clock()))
                self.known.clear()
            return bool(n)

    async def _tariffs_de(self):
        rows, offset = {}, 0
        while True:
            for attempt in range(4):
                try:
                    data = await self.http.json("GET", DE + "tariffs", timeout=30, params={"limit": 500, "offset": offset} if offset else {"limit": 500})
                    break
                except Exception as e:  # noqa: BLE001 - viele Seiten hintereinander bremst der Dienst aus
                    if attempt == 3 or "429" not in str(e):
                        raise
                    await asyncio.sleep(4 * (attempt + 1))
            items = data.get("items") or []
            for t in items:
                price = prices.compact_de(t)
                if price:
                    rows[f"{t.get('source')}|{t.get('original_id')}"] = json.dumps(price)
            offset += len(items)
            if not items or offset >= int(data.get("total_count") or 0):
                break
            await asyncio.sleep(1.5)
        self._store_tariffs(self.db, "DE", rows)
        return len(rows)

    def _store_tariffs(self, db, land, rows):
        """Eine ganze Preisliste austauschen. rows ist fertig ausgewertet, damit die Datenbank nur kurz gesperrt ist."""
        with self.pen:
            db.execute("BEGIN IMMEDIATE")
            try:
                db.execute("DELETE FROM tariffs WHERE land=?", (land,))
                db.executemany("INSERT OR REPLACE INTO tariffs VALUES(?,?,?)", [(land, k, v) for k, v in rows.items()])
                db.execute("COMMIT")
            except BaseException:
                db.execute("ROLLBACK")
                raise

    async def _tariffs_nl(self):
        """97 MB Text, gepackt knapp 5. Deshalb Stück für Stück entpacken und in einem Nebenfaden auswerten."""
        packed = await self.http.raw("GET", NL_TARIFFS, timeout=120, limit=40_000_000)
        day = time.strftime("%Y-%m-%d", time.localtime(self.clock()))
        return await asyncio.to_thread(self._unpack_nl, packed, day)

    def _unpack_nl(self, packed, day):
        rows = {f"{t.get('party_id')}|{t.get('id')}": json.dumps(price) for t in stream(packed) if (price := prices.compact_nl(t, day))}
        db = self.db if self.path == ":memory:" else sqlite3.connect(self.path, isolation_level=None, timeout=30)
        try:
            self._store_tariffs(db, "NL", rows)
            return len(rows)
        finally:
            if db is not self.db:
                db.close()

    def tariff(self, land, key):
        full = land + key
        if full not in self.known:
            row = self.db.execute("SELECT data FROM tariffs WHERE land=? AND id=?", (land, key)).fetchone()
            if len(self.known) > 20_000:
                self.known.clear()
            self.known[full] = json.loads(row[0]) if row else None
        return self.known[full]

    def prices(self, site):
        """Tarife einer Säule, je Ladepunkt-Art eine Liste."""
        out = []
        for group in site.get("groups") or []:
            found = [t for t in (self.tariff(site["land"], k) for k in group) if t]
            if found:
                out.append(found)
        return out

    # ---------- Vorrat ----------

    async def prime(self, lat, lon):
        """Preislisten und die Umgebung des Wohnorts bereithalten."""
        near = set().union(*(lands(*t) for t in around(lat, lon, 60_000)))
        for land in ("DE", "NL"):
            if land in near:
                await self.tariffs(land)
        await self.tiles(sorted(around(lat, lon, 15_000)), fresh=6 * 3600, budget=60)
        self.db.execute("DELETE FROM tiles WHERE ts < ?", (int(self.clock()) - KEEP_S,))


def stream(packed, size=262_144):
    """Elemente einer gepackten JSON-Liste nacheinander, ohne die ganze Liste im Speicher zu halten."""
    unzip, decoder = zlib.decompressobj(31), json.JSONDecoder()
    if packed[:2] != b"\x1f\x8b":  # der Server hat schon entpackt
        yield from json.loads(packed)
        return
    text, begun = "", False
    tail = b""
    for k in range(0, len(packed), size):
        raw = tail + unzip.decompress(packed[k:k + size])
        cut = len(raw)
        while cut and raw[cut - 1] & 0xC0 == 0x80:  # kein Zeichen mitten durchschneiden
            cut -= 1
        if cut and raw[cut - 1] >= 0xC0:
            cut -= 1
        tail = raw[cut:]
        text += raw[:cut].decode("utf-8", "replace")
        pos = 0
        if not begun:
            pos = text.find("[") + 1
            begun = pos > 0
        while True:
            while pos < len(text) and text[pos] in " \r\n\t,":
                pos += 1
            if pos >= len(text) or text[pos] == "]":
                break
            try:
                item, pos = decoder.raw_decode(text, pos)
            except ValueError:
                break
            yield item
        text = text[pos:]
