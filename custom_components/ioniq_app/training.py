"""Trainingsdashboard: holt Rad, Laufen und Kraft aus der Strava-Integration und reicht sie an die Seite /training weiter.

Die Anmeldung bei Strava gehört der Integration ha_strava, hier steht kein eigener Schlüssel. Strava erlaubt 100 Abrufe je
Viertelstunde und 1000 am Tag, und zwar für beide zusammen. Deshalb liegen ausgewertete Einheiten im Zwischenspeicher, und nach
dem ersten Öffnen holt der Takt die übrigen nach und nach. Ernährung und Schlaf kommen aus zwei Dateien im Ordner ioniq_app.
"""

import base64
import datetime as dt
import json
import logging
import os
import re
import sqlite3
import time

import aiohttp

from homeassistant.util import dt as dt_util

LOG = logging.getLogger(__name__)
API = "https://www.strava.com/api/v3"
FILES = ("yazio-tage.json", "schlaf-tage.json")
SPARE_15, SPARE_DAY = 20, 150  # so viele Abrufe bleiben für ha_strava übrig
STEP = 16  # so viele Abrufe macht der Takt auf einmal
DAYS = 26 * 7
DEFAULTS = {"start": 35, "goal": 45, "when": "", "tests": [], "hr_max": 195, "zones": [129, 145, 162, 180], "hours": 4, "strength": 2}
EFFORTS = {"400m": "Fastest400", "1/2 mile": "FastestHalfMile", "1k": "Fastest1k", "1 mile": "FastestMile", "2 mile": "Fastest2Mile", "5k": "Fastest5k",
           "10k": "Fastest10k", "15k": "Fastest15k", "10 mile": "Fastest10Mile", "20k": "Fastest20k", "half-marathon": "FastestHalfMarathon", "marathon": "FastestMarathon"}
# Strava nennt zu den Sätzen keine Muskeln. Reihenfolge zählt, der erste Treffer gilt
MUSCLES = [(re.compile(p, re.I), m) for p, m in (
    (r"leg curl|hamstring|romanian|rdl|beinbeuger", ["hamstrings"]), (r"leg extension|beinstrecker|quad", ["quadriceps"]), (r"calf|waden", ["calves"]),
    (r"squat|leg press|hack|lunge|kniebeuge|beinpresse|ausfallschritt", ["quadriceps", "glutes"]), (r"hip thrust|glute", ["glutes"]), (r"adduct", ["adductors"]), (r"abduct", ["abductors"]),
    (r"back extension|hyperext|rückenstrecker", ["lower back"]), (r"deadlift|kreuzheben", ["back", "glutes"]), (r"crunch|sit.?up|plank|leg raise|bauch", ["abs"]),
    (r"tricep|trizeps|pushdown|skull|dips?\b", ["triceps"]), (r"curl|bizeps|bicep", ["biceps"]), (r"rear delt|face pull|reverse fly", ["shoulders"]),
    (r"lateral raise|shoulder|overhead press|seitheben|schulter|military", ["shoulders"]), (r"pull.?down|pull.?up|chin.?up|klimmz|latzug", ["lats", "biceps"]),
    (r"row|t-bar|rudern", ["upper back", "biceps"]), (r"shrug", ["traps"]), (r"chest|bench|butterfly|pec|fly|brust|bankdr|push.?up", ["chest"]))]
HEVY_SET = re.compile(r"^set\s+\d+:\s*(.+)$", re.I)


class TrainingError(Exception):
    """Fehler mit den Kennungen, die die Seite schon kennt."""

    def __init__(self, code, text="", wait=0):
        super().__init__(text or code)
        self.code, self.wait = code, wait

    def view(self):
        return {"error": {"code": self.code, "message": str(self), "retryable": False, "retryAfterMs": int(self.wait * 1000)}}


def muscles(name):
    return next((m for p, m in MUSCLES if p.search(name)), [])


def sets(text):
    """Übungen und Sätze aus der Beschreibung, wie Hevy sie nach Strava schreibt: Name, darunter „Set 1: 70 kg x 7“."""
    out, name = [], ""
    for line in (text or "").splitlines():
        line = line.strip()
        got = HEVY_SET.match(line)
        if got and name:
            what = got[1]
            kg = re.search(r"(\d+(?:[.,]\d+)?)\s*(kg|lbs?)\b", what, re.I)
            reps = re.search(r"x\s*(\d+)\b|(\d+)\s*(?:reps?|wdh)", what, re.I)
            row = {"exercise_name": name, "muscle_groups": muscles(name)}
            if kg:
                row["weight"] = {"value": f"{kg[1].replace(',', '.')} {kg[2].lower()}"}
            if reps:
                row["reps"] = {"value": reps[1] or reps[2]}
            if time_ := re.search(r"\b(?:(\d+)min)?\s*(\d+)s\b", what):
                row["duration"] = int(time_[1] or 0) * 60 + int(time_[2])
            out.append(row)
        elif line and not got and line[0] not in "\"„“'" and "hevy" not in line.lower():
            name = line[:80]
    return out


def lean(a):
    """Nur das aus einer Aktivität, was die Seite braucht. Karte, Fotos und Ort bleiben bei Strava."""
    return {"watts": bool(a.get("device_watts")), "hr": bool(a.get("has_heartrate")), "hr_avg": a.get("average_heartrate"), "hr_max": a.get("max_heartrate"), "w_avg": a.get("average_watts"),
            "cad": a.get("average_cadence"), "kcal": a.get("calories"), "text": (a.get("description") or "")[:6000], "sport": a.get("sport_type") or a.get("type") or "",
            "best": {EFFORTS[n]: e["elapsed_time"] for e in a.get("best_efforts") or [] if (n := str(e.get("name", "")).lower()) in EFFORTS and e.get("elapsed_time")}}


def view(a, more):
    """Eine Aktivität so, wie die Seite sie erwartet."""
    more = more or {}
    kcal = more.get("kcal") or a.get("calories")
    return {"id": str(a["id"]), "name": a.get("name") or "", "sport_type": a.get("sport_type") or a.get("type") or "", "start_local": (a.get("start_date_local") or "").rstrip("Z"),
            "is_trainer": bool(a.get("trainer")), "description": more.get("text", ""),
            "summary": {"distance": a.get("distance") or 0, "moving_time": a.get("moving_time") or 0, "elapsed_time": a.get("elapsed_time") or 0, "elevation_gain": a.get("total_elevation_gain") or 0,
                        "max_speed": a.get("max_speed") or 0, "relative_effort": a.get("suffer_score"), "total_calories": kcal}}


def clean(raw):
    """Einstellungen der Seite prüfen."""
    def number(key, low, high):
        try:
            v = float(raw.get(key, DEFAULTS[key]))
        except (TypeError, ValueError):
            raise TrainingError("bad_input", "Bitte nur Zahlen eintragen") from None
        if not low <= v <= high:
            raise TrainingError("bad_input", f"Ein Wert liegt außerhalb von {low} bis {high}")
        return int(v) if v == int(v) else round(v, 1)

    out = {"start": number("start", 15, 90), "goal": number("goal", 16, 95), "hr_max": number("hr_max", 140, 220), "hours": number("hours", 0.5, 30), "strength": number("strength", 1, 7),
           "when": str(raw.get("when") or "").strip()[:30]}
    if out["goal"] <= out["start"]:
        raise TrainingError("bad_input", "Das Ziel muss über dem Start liegen")
    try:
        out["zones"] = [int(x) for x in raw.get("zones") or DEFAULTS["zones"]]
        out["tests"] = sorted({dt.date.fromisoformat(str(x)).isoformat() for x in raw.get("tests") or []})[:12]
    except (TypeError, ValueError):
        raise TrainingError("bad_input", "Zonen oder Testtermine sind nicht lesbar") from None
    if len(out["zones"]) != 4 or not 60 <= out["zones"][0] < out["zones"][1] < out["zones"][2] < out["zones"][3] <= 220:
        raise TrainingError("bad_input", "Die vier Pulsgrenzen müssen ansteigen")
    return out


class Training:
    def __init__(self, hass, store, path=":memory:", folder=""):
        self.hass, self.store, self.folder = hass, store, folder
        if path != ":memory:":
            os.makedirs(os.path.dirname(path), exist_ok=True)
        self.db = sqlite3.connect(path, isolation_level=None, check_same_thread=False)
        self.db.execute("CREATE TABLE IF NOT EXISTS cache(id TEXT, kind TEXT, ts INTEGER, data TEXT, PRIMARY KEY(id, kind))")
        self._lists = {}
        self._used, self._limit, self._seen = [0, 0], [100, 1000], 0.0  # Abrufe in der laufenden Viertelstunde und am Tag
        self._closed_until = 0.0
        self._next = 0.0

    def close(self):
        self.db.close()

    # ---------- Strava ----------

    def _session(self):
        """Die angemeldete Verbindung der Strava-Integration."""
        for part in (self.hass.data.get("ha_strava") or {}).values():
            if session := getattr(part, "oauth_session", None):
                return session
        raise TrainingError("server_not_connected", "Strava ist in Home Assistant nicht verbunden")

    def room(self, spare=0):
        """Wie viele Abrufe jetzt noch gehen."""
        now = time.time()
        if now < self._closed_until:
            return 0
        used15 = self._used[0] if int(now // 900) == int(self._seen // 900) else 0
        used_day = self._used[1] if int(now // 86400) == int(self._seen // 86400) else 0
        return max(0, min(self._limit[0] - SPARE_15 - used15, self._limit[1] - SPARE_DAY - used_day) - spare)

    @staticmethod
    def _pause():
        return 900 - time.time() % 900 + 5

    async def _get(self, path, **params):
        session = self._session()
        if self.room() <= 0:
            raise TrainingError("rate_limited", "Strava lässt gerade keine weiteren Abrufe zu", self._pause())
        try:
            r = await session.async_request("GET", API + path, params={k: str(v) for k, v in params.items()}, timeout=aiohttp.ClientTimeout(total=25))
            async with r:
                self._count(r.headers)
                if r.status == 429:
                    self._closed_until = time.time() + self._pause()
                    raise TrainingError("rate_limited", "Strava lässt gerade keine weiteren Abrufe zu", self._pause())
                if r.status in (401, 403):
                    raise TrainingError("needs_reauth", "Strava verlangt eine neue Anmeldung")
                if r.status == 404:
                    raise TrainingError("not_found", "Bei Strava nicht gefunden")
                if r.status >= 400:
                    raise TrainingError("server_unavailable", f"Strava antwortet mit Fehler {r.status}")
                return await r.json()
        except (aiohttp.ClientError, TimeoutError, OSError, ValueError) as err:
            LOG.info("Strava: %s", type(err).__name__)
            raise TrainingError("server_unavailable", "Strava antwortet nicht") from None

    def _count(self, headers):
        def pair(name):
            try:
                a, b = (headers.get("X-ReadRateLimit-" + name) or headers.get("X-RateLimit-" + name) or "").split(",")
                return [int(a), int(b)]
            except ValueError:
                return None

        self._limit = pair("Limit") or self._limit
        now, used = time.time(), pair("Usage")
        if used is None:  # ohne Angabe selbst zählen
            same, day = int(now // 900) == int(self._seen // 900), int(now // 86400) == int(self._seen // 86400)
            used = [(self._used[0] if same else 0) + 1, (self._used[1] if day else 0) + 1]
        self._used, self._seen = used, now

    # ---------- Zwischenspeicher ----------

    def _read(self, id_, kind):
        row = self.db.execute("SELECT data FROM cache WHERE id=? AND kind=?", (str(id_), kind)).fetchone()
        return json.loads(row[0]) if row else None

    def _write(self, id_, kind, data):
        self.db.execute("INSERT OR REPLACE INTO cache VALUES(?,?,?,?)", (str(id_), kind, int(time.time()), json.dumps(data, separators=(",", ":"))))

    async def rows(self, start, end, refresh=False):
        """Aktivitäten von … bis (Ortszeit, „JJJJ-MM-TTTHH:MM:SS“), neueste zuerst."""
        now = time.time()
        key, hit = (start, end), self._lists.get((start, end))
        if hit and not refresh and now - hit[0] < (6 * 3600 if end and end < dt_util.now().isoformat()[:10] else 240):
            return hit[1]
        params = {"per_page": 200, "after": int(self._epoch(start)) - 86400}
        if end:
            params["before"] = int(self._epoch(end)) + 86400
        got = []
        for page in range(1, 6):
            part = await self._get("/athlete/activities", page=page, **params)
            got += part
            if len(part) < 200:
                break
        local = lambda a: (a.get("start_date_local") or "").rstrip("Z")
        got = sorted((a for a in got if a.get("id") and local(a) >= start and (not end or local(a) <= end)), key=local, reverse=True)
        self._lists = {k: v for k, v in self._lists.items() if now - v[0] < 86400} | {key: (now, got)}
        return got

    @staticmethod
    def _epoch(local):
        try:
            at = dt.datetime.fromisoformat(local)
        except ValueError:
            raise TrainingError("bad_input", "Zeitraum nicht lesbar") from None
        return at.replace(tzinfo=dt_util.get_default_time_zone()).timestamp()

    async def detail(self, id_, refresh=False):
        hit = self._read(id_, "detail")
        if hit and not refresh:
            return hit
        try:
            data = lean(await self._get(f"/activities/{id_}", include_all_efforts="false"))
        except TrainingError as err:
            if hit and err.code in ("rate_limited", "server_unavailable"):
                return hit
            raise
        self._write(id_, "detail", data)
        return data

    async def series(self, id_, refresh=False):
        """Verlauf einer Einheit: Zeit, Strecke, Puls, Watt und Trittfrequenz."""
        hit = self._read(id_, "series")
        if hit is not None and not refresh:
            return hit
        d = await self.detail(id_)
        try:
            raw = await self._get(f"/activities/{id_}/streams", keys="time,distance,heartrate,watts,cadence", key_by_type="true")
        except TrainingError as err:
            if err.code != "not_found":  # ohne Aufzeichnung, etwa von Hand eingetragen
                raise
            raw = {}
        get = lambda k: ((raw.get(k) or {}).get("data")) if isinstance(raw, dict) else None
        out = {"time": get("time"), "distance": get("distance"), "heart_rate": get("heartrate"), "watts": get("watts") if d["watts"] else None, "cadence": get("cadence")}
        if out["cadence"] and self._feet(d):
            out["cadence"] = [v * 2 if v else v for v in out["cadence"]]  # Strava zählt nur ein Bein
        out = {k: v for k, v in out.items() if v}
        self._write(id_, "series", out)
        return out

    @staticmethod
    def _feet(d):
        return d["sport"].endswith(("Run", "Walk", "Hike"))

    # ---------- Was die Seite fragt ----------

    async def list_activities(self, body, refresh):
        self.store.put("training_used", int(time.time()))
        got = await self.rows(str(body.get("range_start") or "")[:19], str(body.get("range_end") or "")[:19], refresh)
        return {"activities": [view(a, self._read(a["id"], "detail")) for a in got], "has_next_page": False, "end_cursor": None}

    async def get_activity_performance(self, body, refresh):
        d = await self.detail(self._id(body), refresh)
        cad = d["cad"] * 2 if d["cad"] and self._feet(d) else d["cad"]
        return {"has_device_watts": d["watts"], "has_heartrate": d["hr"], "average_heartrate": d["hr_avg"], "max_heartrate": d["hr_max"], "average_watts": d["w_avg"] if d["watts"] else None,
                "average_cadence": cad, "calories": d["kcal"], "best_efforts": [{"name": k, "value": v, "unit": "seconds"} for k, v in d["best"].items()]}

    async def get_activity_streams(self, body, refresh):
        return await self.series(self._id(body), refresh)

    async def get_strength_workout_details(self, body, _refresh):
        out = []
        for id_ in list(body.get("activity_ids") or [])[-40:][::-1]:  # neueste zuerst
            id_ = self._id({"activity_id": id_})
            d = self._read(id_, "detail")
            if d is None and self.room(30) > 0:
                try:
                    d = await self.detail(id_)
                except TrainingError:
                    break
            if d:
                out.append({"activity_id": id_, "exercise_sets": sets(d["text"])})
        return out

    async def get_athlete_profile(self, _body, refresh):
        a = await self._me("/athlete", "me", refresh)
        return {"weight": a.get("weight") or None}

    async def get_athlete_zones(self, _body, refresh):
        ftp = (await self._me("/athlete", "me", refresh)).get("ftp") or None
        heart = (await self._me("/athlete/zones", "zones", refresh)).get("heart_rate") or {}
        return {"ftp": ftp, "ftp_is_estimated": False, "heart_rate_zone_source": "Custom" if heart.get("custom_zones") else "MaxHeartRateFromAge",
                "heart_rate_zones": [{"zone": i + 1, "min": z.get("min"), "max": z.get("max")} for i, z in enumerate(heart.get("zones") or [])]}

    async def _me(self, path, kind, refresh):
        row = self.db.execute("SELECT ts, data FROM cache WHERE id='' AND kind=?", (kind,)).fetchone()
        if row and not refresh and time.time() - row[0] < 12 * 3600:
            return json.loads(row[1])
        try:
            data = await self._get(path)
        except TrainingError:
            if row:
                return json.loads(row[1])
            raise
        if kind == "me":  # Name und Ort braucht die Seite nicht
            data = {k: data.get(k) for k in ("weight", "ftp")}
        self._write("", kind, data)
        return data

    async def search_files(self, body, _refresh):
        name = next((f for f in FILES if f in str(body.get("query", ""))), None)
        stat = await self.hass.async_add_executor_job(self._stat, name) if name else None
        return {"files": [{"id": name, "title": name, "mimeType": "application/json", "modifiedTime": dt.datetime.fromtimestamp(stat, dt.UTC).isoformat()}] if stat else []}

    async def download_file_content(self, body, _refresh):
        name = body.get("fileId")
        if name not in FILES:
            raise TrainingError("bad_input", "Diese Datei gibt es nicht")
        try:
            data = await self.hass.async_add_executor_job(self._load, name)
        except OSError:
            raise TrainingError("tool_error", f"{name} ist nicht lesbar") from None
        return {"content": base64.b64encode(data).decode()}

    def _stat(self, name):
        try:
            return os.stat(os.path.join(self.folder, name)).st_mtime
        except OSError:
            return None

    def _load(self, name):
        with open(os.path.join(self.folder, name), "rb") as f:
            return f.read(5_000_000)

    @staticmethod
    def _id(body):
        id_ = str(body.get("activity_id") or "")
        if not id_.isdigit() or len(id_) > 20:
            raise TrainingError("bad_input", "Aktivität fehlt")
        return id_

    TOOLS = ("list_activities", "get_activity_performance", "get_activity_streams", "get_strength_workout_details", "get_athlete_profile", "get_athlete_zones", "search_files", "download_file_content")

    async def call(self, tool, body, refresh=False):
        """Antwort im Aufbau, den die Seite versteht: payload oder error."""
        if tool not in self.TOOLS:
            return TrainingError("bad_input", "Unbekannte Abfrage").view()
        try:
            return {"payload": await getattr(self, tool)(body, refresh)}
        except TrainingError as err:
            return err.view()

    # ---------- Einstellungen ----------

    def settings(self):
        saved = self.store.get("training") or {}
        return DEFAULTS | {k: v for k, v in saved.items() if k in DEFAULTS} | {"set": bool(saved)}

    def save(self, raw):
        self.store.put("training", clean(raw))
        return self.settings()

    # ---------- Takt ----------

    async def tick(self, force=False):
        """Füllt nach dem ersten Öffnen den Zwischenspeicher, neueste Einheiten zuerst. Danach reicht ein Blick je Stunde."""
        now = time.monotonic()
        if not force and now < self._next:
            return False
        self._next = now + 300
        if time.time() - (self.store.get("training_used") or 0) > 14 * 86400:
            return False
        start = (dt_util.now() - dt.timedelta(days=DAYS)).strftime("%Y-%m-%dT00:00:00")
        left, done = STEP, 0
        try:
            for a in await self.rows(start, ""):
                if left <= 0 or self.room(10) <= 0:
                    break
                sport = a.get("sport_type") or a.get("type") or ""
                if not sport.endswith(("Ride", "Run")) and sport not in ("WeightTraining", "Workout") or self._epoch((a.get("start_date_local") or "").rstrip("Z")) + (a.get("elapsed_time") or 0) > time.time() - 7200:
                    continue
                if self._read(a["id"], "detail") is None:
                    d, left, done = await self.detail(a["id"]), left - 1, done + 1
                else:
                    d = self._read(a["id"], "detail")
                if sport.endswith(("Ride", "Run")) and (d["hr"] or d["watts"] or sport.endswith("Run")) and self._read(a["id"], "series") is None:
                    await self.series(a["id"])
                    left, done = left - 1, done + 1
        except TrainingError as err:
            LOG.info("Training: %s", err)
        if left > 0:  # alles da
            self._next = now + 3600
        return done > 0
