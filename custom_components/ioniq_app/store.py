"""SQLite-Ablage und Einstellungen."""

import copy
import json
import os
import sqlite3
import time

DEFAULTS = {
    "car": {
        "name": "Ioniq 3",
        "usable_kwh": 41.0,
        "mass_kg": 1650,
        "cda": 0.605,
        "heat_pump": True,
        "ac_kw": 11,
        "device": "",
    },
    "plan": {
        "arrival_soc": 15,
        "min_stop_soc": 10,
        "max_charge_soc": 80,
        "min_power_kw": 100,
        "cruise_kmh": 120,
        "overhead_min": 5,
        "strategy": "balanced",
        "precondition": True,
        "prefer": ["EnBW", "EWE Go"],
        "avoid": ["Tesla"],
    },
    "consumption": {"mode": "auto", "manual_factor": 1.0},
    "leasing": {
        "start": "",
        "months": 48,
        "km_per_year": 20000,
        "start_km": 0,
        "over_ct": 10.0,
        "under_ct": 5.0,
        "tolerance_km": 2500,
        "under_max_km": 10000,
    },
    # Preise in ct/kWh, Stand 24.12.2026. "to" und "from" sind Datumsgrenzen (einschließlich).
    "tariffs": [
        {"match": "Zuhause", "ct": 30.0, "label": "Netzstrom"},
        {"match": "EnBW", "ct": 54.0, "label": "EnBW mobility+ S"},
        {"match": "EWE Go HOCHTIEF", "ct": 62.0, "label": "EWE Go Partner"},
        {"match": "EWE Go", "ct": 52.0, "label": "EWE Go"},
        {"match": "Lidl", "ct": 27.0, "label": "Lidl Plus", "to": "2026-12-31"},
        {"match": "Lidl", "ct": 42.0, "label": "Lidl Plus", "from": "2027-01-01"},
        {"match": "Allego", "ct": 59.0, "label": "Allego Smart"},
        {"match": "IONITY", "ct": 72.0, "label": "ohne Vertrag"},
    ],
    "tariff_default_ct": 69.0,
    "notify": {
        "phone": "",
        "car_ui": True,
        "charged": True,
        "low_soc": 20,
        "precondition": True,
        "reroute": True,
        "auto_navigate": False,
        "high_accuracy": True,
        "stale_hours": 36,
    },
    "places": [],
    "tomtom_key": "",
    "fuel_key": "",
    "fuel": {"radius_km": 15, "follow": True},
}

SCHEMA = """
CREATE TABLE IF NOT EXISTS kv(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS readings(ts INTEGER PRIMARY KEY, soc REAL, odo REAL, range REAL, charging INTEGER,
  plugged INTEGER, temp REAL, lat REAL, lon REAL);
CREATE TABLE IF NOT EXISTS charges(id INTEGER PRIMARY KEY, key TEXT UNIQUE, start INTEGER, end INTEGER, soc0 REAL,
  soc1 REAL, kwh REAL, kwh_in REAL, place TEXT, lat REAL, lon REAL, ct REAL, exact INTEGER DEFAULT 0,
  label TEXT, edited INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS drives(id INTEGER PRIMARY KEY, start INTEGER, end INTEGER, km REAL, kwh REAL, model REAL,
  temp REAL, name TEXT);
CREATE TABLE IF NOT EXISTS stations(id TEXT PRIMARY KEY, lat REAL, lon REAL, data TEXT, seen INTEGER);
CREATE TABLE IF NOT EXISTS plans(id TEXT PRIMARY KEY, ts INTEGER, data TEXT);
CREATE TABLE IF NOT EXISTS events(ts INTEGER, kind TEXT, text TEXT);
CREATE INDEX IF NOT EXISTS stations_pos ON stations(lat, lon);
"""


def merge(base, extra):
    out = copy.deepcopy(base)
    for key, value in (extra or {}).items():
        if isinstance(value, dict) and isinstance(out.get(key), dict):
            out[key] = merge(out[key], value)
        elif key in out:
            out[key] = copy.deepcopy(value)
    return out


class Store:
    def __init__(self, path):
        if path != ":memory:":
            os.makedirs(os.path.dirname(path), exist_ok=True)
        self.db = sqlite3.connect(path, isolation_level=None, check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.executescript(SCHEMA)
        if path != ":memory:":
            os.chmod(path, 0o600)
        self._settings = merge(DEFAULTS, self.get("settings", {}))

    def close(self):
        self.db.close()

    # Schlüssel/Wert
    def get(self, key, default=None):
        row = self.db.execute("SELECT value FROM kv WHERE key=?", (key,)).fetchone()
        return json.loads(row[0]) if row else default

    def put(self, key, value):
        self.db.execute("INSERT INTO kv VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                        (key, json.dumps(value, ensure_ascii=False)))

    def drop(self, key):
        self.db.execute("DELETE FROM kv WHERE key=?", (key,))

    @property
    def settings(self):
        return self._settings

    def update_settings(self, patch):
        self._settings = merge(self._settings, validate(patch))
        self.put("settings", self._settings)
        return self._settings

    def rows(self, sql, args=()):
        return [dict(r) for r in self.db.execute(sql, args)]

    def one(self, sql, args=()):
        row = self.db.execute(sql, args).fetchone()
        return dict(row) if row else None

    def run(self, sql, args=()):
        return self.db.execute(sql, args)

    def log(self, kind, text):
        self.db.execute("INSERT INTO events VALUES(?,?,?)", (int(time.time()), kind, text[:400]))
        self.db.execute("DELETE FROM events WHERE rowid NOT IN (SELECT rowid FROM events ORDER BY rowid DESC LIMIT 400)")


LIMITS = {
    ("car", "usable_kwh"): (20, 120), ("car", "mass_kg"): (900, 3500), ("car", "cda"): (0.4, 1.2), ("car", "ac_kw"): (2, 22),
    ("plan", "arrival_soc"): (3, 80), ("plan", "min_stop_soc"): (3, 40), ("plan", "max_charge_soc"): (50, 100),
    ("plan", "min_power_kw"): (11, 350), ("plan", "cruise_kmh"): (80, 170), ("plan", "overhead_min"): (0, 30),
    ("consumption", "manual_factor"): (0.6, 1.8),
    ("leasing", "months"): (1, 84), ("leasing", "km_per_year"): (1000, 80000), ("leasing", "start_km"): (0, 500000),
    ("leasing", "over_ct"): (0, 100), ("leasing", "under_ct"): (0, 100), ("leasing", "tolerance_km"): (0, 20000),
    ("leasing", "under_max_km"): (0, 100000),
    ("notify", "low_soc"): (0, 60), ("notify", "stale_hours"): (0, 240),
    ("fuel", "radius_km"): (1, 25),
}


KEYS = {"tomtom_key": "TomTom", "fuel_key": "Tankerkönig"}  # stehen nie in einer Antwort


class Invalid(ValueError):
    pass


def validate(patch):
    """Nur bekannte Felder mit passendem Typ und in sinnvollen Grenzen durchlassen."""
    if not isinstance(patch, dict):
        raise Invalid("Einstellungen fehlen")
    out = {}
    for key, value in patch.items():
        if key not in DEFAULTS:
            continue
        ref = DEFAULTS[key]
        if isinstance(ref, dict):
            if not isinstance(value, dict):
                raise Invalid(f"{key}: Format")
            part = {}
            for name, item in value.items():
                if name not in ref:
                    continue
                want = ref[name]
                if isinstance(want, bool):
                    if not isinstance(item, bool):
                        raise Invalid(f"{key}.{name}: ja oder nein")
                elif isinstance(want, (int, float)):
                    if isinstance(item, bool) or not isinstance(item, (int, float)) or item != item:
                        raise Invalid(f"{key}.{name}: Zahl fehlt")
                    low, high = LIMITS.get((key, name), (-1e9, 1e9))
                    if not low <= item <= high:
                        raise Invalid(f"{key}.{name}: nur {low} bis {high}")
                elif isinstance(want, str):
                    if not isinstance(item, str) or len(item) > 200:
                        raise Invalid(f"{key}.{name}: Text fehlt")
                elif isinstance(want, list):
                    if not isinstance(item, list) or len(item) > 40 or not all(isinstance(x, str) and len(x) < 80 for x in item):
                        raise Invalid(f"{key}.{name}: Liste fehlt")
                part[name] = item
            if key == "leasing" and part.get("start"):
                try:
                    time.strptime(part["start"], "%Y-%m-%d")
                except ValueError:
                    raise Invalid("leasing.start: Datum fehlt") from None
            if key == "plan" and part.get("strategy", "balanced") not in ("fast", "balanced", "cheap"):
                raise Invalid("plan.strategy")
            if key == "consumption" and part.get("mode", "auto") not in ("auto", "manual"):
                raise Invalid("consumption.mode")
            out[key] = part
        elif key == "tariffs":
            if not isinstance(value, list) or len(value) > 60:
                raise Invalid("tariffs: Liste fehlt")
            rows = []
            for row in value:
                if not isinstance(row, dict) or not str(row.get("match", "")).strip():
                    raise Invalid("tariffs: Anbieter fehlt")
                ct = row.get("ct")
                if isinstance(ct, bool) or not isinstance(ct, (int, float)) or not 0 <= ct <= 300:
                    raise Invalid("tariffs: Preis fehlt")
                clean = {"match": str(row["match"]).strip()[:60], "ct": float(ct), "label": str(row.get("label", ""))[:60]}
                for edge in ("from", "to"):
                    if row.get(edge):
                        clean[edge] = str(row[edge])[:10]
                rows.append(clean)
            out[key] = rows
        elif key == "places":
            if not isinstance(value, list) or len(value) > 40:
                raise Invalid("places: Liste fehlt")
            rows = []
            for row in value:
                try:
                    lat, lon = float(row["lat"]), float(row["lon"])
                    name = str(row["name"]).strip()[:60]
                except (KeyError, TypeError, ValueError):
                    raise Invalid("places: Ort unvollständig") from None
                if not name or not (-90 <= lat <= 90 and -180 <= lon <= 180):
                    raise Invalid("places: Ort unvollständig")
                rows.append({"name": name, "sub": str(row.get("sub", ""))[:80], "lat": lat, "lon": lon,
                             "icon": str(row.get("icon", "pin"))[:12]})
            out[key] = rows
        elif key == "tariff_default_ct":
            if isinstance(value, bool) or not isinstance(value, (int, float)) or not 0 <= value <= 300:
                raise Invalid("tariff_default_ct: Preis fehlt")
            out[key] = float(value)
        elif key in KEYS:
            if not isinstance(value, str) or len(value) > 120 or not all(c.isalnum() or c in "-_" for c in value):
                raise Invalid(f"{KEYS[key]}-Schlüssel: nur Buchstaben, Ziffern und Striche")
            out[key] = value
    return out


def tariff(settings, name, day):
    """(ct/kWh, Bezeichnung, bekannt) für einen Betreiber am Tag JJJJ-MM-TT."""
    low = (name or "").lower()
    for row in settings["tariffs"]:
        if row["match"].lower() in low and row.get("from", "") <= day <= row.get("to", "9999"):
            return row["ct"], row["label"], True
    return settings["tariff_default_ct"], "geschätzt", False
