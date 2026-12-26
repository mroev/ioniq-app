"""Autodaten aus Home Assistant lesen, Verlauf, Ladeprotokoll, Leasing und eigener Verbrauch.

Gefunden werden die Entitäten über die Registry (unique_id), nicht über den Namen. So spielt es keine
Rolle, ob HA auf Deutsch läuft oder Entitäten umbenannt wurden.
"""

import datetime as dt
import logging
import time
from zoneinfo import ZoneInfo

from . import energy, prices
from .geo import dist
from .learn import Learner

LOG = logging.getLogger("ioniq.car")
TZ = ZoneInfo("Europe/Berlin")

PLEOS = {
    "soc": "batteries_charge_stateofcharge", "soc2": "powertrains_batteries_main_remainratio", "range": "powertrains_distancetoempties_ev",
    "odo": "driving_odometer", "charging": "batteries_charge_charging", "plugged": "batteries_charge_plugin", "left": "batteries_charge_remaintime",
    "limit_ac": "batteries_charge_targetstateofcharge_standard", "limit_dc": "batteries_charge_targetstateofcharge_quick",
    "power": "estimated_charger_input_power", "temp": "status_outsidetemperature", "climate": "status_climatecontrol_status",
    "tyre_fl": "status_tire_row1_left", "tyre_fr": "status_tire_row1_right", "tyre_rl": "status_tire_row2_left", "tyre_rr": "status_tire_row2_right",
    "door_fl": "status_doors_row1_left", "door_fr": "status_doors_row1_right", "door_rl": "status_doors_row2_left", "door_rr": "status_doors_row2_right",
    "boot": "status_trunk", "bonnet": "status_hood", "lock": "door_lock", "ignition": "driving_ignition_status", "warnings": "status_warnings",
    "last_session": "last_charging_session_energy", "location": "location",
}
KIA = {
    "soc": "ev_battery_percentage", "range": "_ev_driving_range", "odo": "_odometer", "charging": "ev_battery_is_charging",
    "plugged": "ev_battery_is_plugged_in", "left": "ev_estimated_current_charge_duration", "limit_ac": "ev_charge_limits_ac",
    "limit_dc": "ev_charge_limits_dc", "power": "ev_charging_power", "temp": "_outside_temperature", "climate": "air_control_is_on",
    "tyre_fl": "tire_pressure_front_left", "tyre_fr": "tire_pressure_front_right", "tyre_rl": "tire_pressure_rear_left",
    "tyre_rr": "tire_pressure_rear_right", "door_fl": "front_left_door_is_open", "door_fr": "front_right_door_is_open",
    "door_rl": "back_left_door_is_open", "door_rr": "back_right_door_is_open", "boot": "trunk_is_open", "bonnet": "hood_is_open",
    "lock": "door_lock", "aux": "car_battery_percentage", "updated": "last_updated_at", "location": "location", "ignition": "engine_is_running",
    "tyre_warn": "tire_pressure_all_warning_is_on",
}
PLATFORMS = {"pleos_vehicle_data": ("pleos", PLEOS), "kia_uvo": ("bluelink", KIA)}
SOURCE_NAME = {"pleos": "Hyundai-Schnittstelle", "bluelink": "Bluelink"}
CONNECTION = {
    "no_vehicles": "Hyundai gibt für diesen Schlüssel kein Auto frei. Den Schlüssel erst anlegen, wenn das Auto im myHyundai-Konto ist",
    "key_required": "Der Hyundai-Schlüssel ist abgelaufen oder ungültig. In Home Assistant neu eintragen",
    "api_unavailable": "Die Hyundai-Schnittstelle antwortet gerade nicht", "rate_limited": "Hyundai bremst die Abfragen, es geht von allein weiter",
}
NONE = (None, "", "unknown", "unavailable", "none")


def discover(entities, devices):
    """{Geräte-ID: {source, name, ids: {Feld: entity_id}}} je Auto, dazu die Verbindungssensoren."""
    cars, links = {}, []
    for e in entities:
        spec = PLATFORMS.get(e.get("platform"))
        if not spec or e.get("disabled_by"):
            continue
        uid = str(e.get("unique_id") or "")
        if uid.endswith("_api_status") and spec[0] == "pleos":
            links.append(e["entity_id"])
            continue
        car = cars.setdefault(e.get("device_id") or "?", {"source": spec[0], "name": devices.get(e.get("device_id"), ""), "ids": {}})
        best = None
        for field, key in spec[1].items():
            if uid.endswith("_" + key) or uid.endswith(key) and key.startswith("_"):
                if best is None or len(key) > len(spec[1][best]):
                    best = field
        domain = e["entity_id"].split(".")[0]
        if best == "location" and domain != "device_tracker" or best is None:
            continue
        car["ids"].setdefault(best, e["entity_id"])
    return {k: v for k, v in cars.items() if "soc" in v["ids"] or "soc2" in v["ids"] or "odo" in v["ids"]}, links


def number(state):
    try:
        value = float(state["state"])
        return value if value == value and abs(value) < 1e9 else None
    except (TypeError, ValueError, KeyError):
        return None


def stamp(text):
    try:
        t = dt.datetime.fromisoformat(str(text).replace("Z", "+00:00"))
        return (t if t.tzinfo else t.replace(tzinfo=TZ)).timestamp()
    except ValueError:
        return None


def bar(value, unit):
    unit = (unit or "").lower()
    if value is None:
        return None
    return round({"psi": value * 0.0689476, "kpa": value / 100}.get(unit, value), 2)


def km(value, unit):
    return None if value is None else value * {"mi": 1.609344, "miles": 1.609344, "mile": 1.609344, "m": 0.001, "meter": 0.001, "ft": 0.0003048}.get((unit or "").lower(), 1.0)


def read(car, states, now):
    """Zustände in ein einheitliches Bild übersetzen."""
    ids = car["ids"]

    def raw(field):
        s = states.get(ids.get(field, ""))
        return None if not s or s["state"] in NONE else s

    def unit(field):
        return (raw(field) or {}).get("attributes", {}).get("unit_of_measurement")

    def flag(field):
        s = raw(field)
        return None if not s else s["state"] in ("on", "open", "true", "unlocked")

    def when(field):
        s = raw(field)
        if not s:
            return None
        attrs = s.get("attributes", {})
        return stamp(attrs["reported_at"]) if attrs.get("reported_at") else None

    soc_field = "soc" if raw("soc") else "soc2"
    general = stamp(raw("updated")["state"]) if raw("updated") else None
    soc_s = raw(soc_field)
    soc_ts = when(soc_field) or general or (stamp(soc_s.get("last_updated")) if soc_s else None)
    doors = {}
    for key in ("fl", "fr", "rl", "rr"):
        s = raw("door_" + key)
        doors[key] = None if not s else s["state"] in ("open", "on")
    if car["source"] == "pleos":
        lock = raw("lock")
        locked = None if not lock else lock["state"] == "off"
    else:
        lock = raw("lock")
        locked = None if not lock else lock["state"] == "locked"
    loc = states.get(ids.get("location", "")) or {}
    attrs = loc.get("attributes", {})
    power = number(raw("power") or {})
    if power is not None and (unit("power") or "").lower() == "w":
        power /= 1000
    out = {
        "source": car["source"], "source_name": SOURCE_NAME[car["source"]], "name": car["name"],
        "soc": number(soc_s or {}), "soc_ts": soc_ts, "range": km(number(raw("range") or {}), unit("range")),
        "odo": km(number(raw("odo") or {}), unit("odo")), "charging": flag("charging"), "plugged": flag("plugged"), "left_min": number(raw("left") or {}),
        "limit_ac": number(raw("limit_ac") or {}), "limit_dc": number(raw("limit_dc") or {}), "power_kw": power,
        "temp": number(raw("temp") or {}), "climate": flag("climate"), "locked": locked, "doors": doors, "boot": flag("boot"), "bonnet": flag("bonnet"),
        "tyres": {k: bar(number(raw("tyre_" + k) or {}), unit("tyre_" + k)) for k in ("fl", "fr", "rl", "rr")},
        "tyre_warn": flag("tyre_warn"), "aux": number(raw("aux") or {}), "ignition": flag("ignition"),
        "lat": attrs.get("latitude"), "lon": attrs.get("longitude"),
        "pos_ts": stamp(attrs["reported_at"]) if attrs.get("reported_at") else general,
        "warnings": (raw("warnings") or {}).get("state"),
    }
    # Pleos meldet den Fahrerdruck auch als 254 oder 0, wenn das Auto schläft.
    out["tyres"] = {k: v if v and 0.5 < v < 6 else None for k, v in out["tyres"].items()}
    if out["warnings"] in ("0", "none", "None", "ok", "clear"):
        out["warnings"] = None
    if not out["charging"]:
        out["left_min"] = None
    seen = [t for t in (soc_ts, general, when("odo"), when("range"), when("lock"), when("door_fl")) if t]
    out["soc_src"] = SOURCE_NAME[car["source"]]
    out["ts"] = max(seen) if seen else None
    out["age_min"] = None if out["ts"] is None else max(0, round((now - out["ts"]) / 60))
    out["asked"] = stamp((states.get(ids.get(soc_field, "")) or {}).get("last_reported"))  # so frisch ist die Abfrage, nicht der Wert
    last = raw("last_session")
    out["last_session"] = (last or {}).get("attributes") if last else None
    return out


def blend(one, two):
    """Zwei Quellen für dasselbe Auto: Die jüngere gilt, die ältere füllt nur Lücken."""
    new, old = (one, two) if (one["soc_ts"] or 0) >= (two["soc_ts"] or 0) else (two, one)
    out = dict(new)
    for key, value in old.items():
        if key in ("doors", "tyres"):
            out[key] = {k: new[key][k] if new[key][k] is not None else v for k, v in value.items()}
        elif out.get(key) is None:
            out[key] = value
    if (old["pos_ts"] or 0) > (new["pos_ts"] or 0) and old["lat"] is not None:
        out |= {k: old[k] for k in ("lat", "lon", "pos_ts")}
    if not out["charging"]:
        out["left_min"] = out["power_kw"] = None
    return out | {"asked": max(one["asked"] or 0, two["asked"] or 0) or None}


def empty(now):
    """Bild ohne Auto-Integration, etwa wenn nur Android Auto Werte liefert."""
    nothing = dict.fromkeys(("name", "soc", "soc_ts", "range", "odo", "charging", "plugged", "left_min", "limit_ac", "limit_dc", "power_kw", "temp", "climate",
                             "locked", "boot", "bonnet", "tyre_warn", "aux", "ignition", "lat", "lon", "pos_ts", "warnings", "ts", "age_min", "last_session", "soc_src", "asked"))
    corners = dict.fromkeys(("fl", "fr", "rl", "rr"))
    return nothing | {"source": "auto", "source_name": "Android Auto", "doors": dict(corners), "tyres": dict(corners)}


class CarService:
    """Hält das aktuelle Bild und schreibt Verlauf und Ladevorgänge."""

    def __init__(self, store, bridge, providers):
        self.store, self.bridge, self.providers = store, bridge, providers
        self.state, self.cars, self.links = None, {}, []
        self.journal = None  # bekommt jede neue Meldung vom Auto
        self.learner = Learner(store, providers)
        self.thermometers = []  # Außentemperatur in Home Assistant, die beste Quelle zuerst
        self.found_ts = 0
        self.problem = ""

    def refresh(self, now=None):
        """Neues Bild holen. Rückgabe: (vorher, jetzt)."""
        now = now or time.time()
        if now - self.found_ts > 600 or not self.cars and now - self.found_ts > 25:
            self.cars, self.links = discover(*self.bridge.registry())
            self.thermometers = self.bridge.thermometers()
            self.found_ts = now
        self.problem = ""
        for link in self.links:
            text = CONNECTION.get((self.bridge.get(link) or {}).get("state"))
            if text:
                self.problem = text
        before = self.state
        car = self._pick(now)
        live = self.android_auto(now)
        if not car and not live:
            self.state = None
            self.problem = self.problem or "In Home Assistant ist noch kein Auto eingerichtet"
            return before, None
        self.state = read(car, self.bridge, now) if car else empty(now)
        twin = car and self._twin(car, self.state, now)
        if twin:
            self.state = blend(self.state, twin)
        if live and (self.state["soc_ts"] is None or live["ts"] > self.state["soc_ts"]):
            self.state |= {"soc": live["soc"], "soc_ts": live["ts"], "ts": max(live["ts"], self.state["ts"] or 0), "soc_src": "Android Auto",
                           "age_min": max(0, round((now - live["ts"]) / 60))}
            for key in ("range", "odo"):
                if live[key] is not None and (self.state[key] is None or key == "range" or live[key] >= self.state[key]):
                    self.state[key] = live[key]
            if live["charging"] is not None:
                self.state["charging"] = live["charging"]
            if not car:
                self.problem = ""
        if self.state["soc"] is None and not self.problem:
            self.problem = "Das Auto liefert noch keinen Akkustand"
        self.state["temp_src"] = None if self.state["temp"] is None else "Auto"
        if self.state["temp"] is None:
            self.state["temp"], self.state["temp_src"] = self.outside(now)
        self.record(self.state, now)
        return before, self.state

    def outside(self, now=None):
        """(Außentemperatur, Quelle). Das Auto verrät sie nicht, also zählt die eigene Wetterstation, sonst das Wetter in Home Assistant."""
        want = self.store.settings["car"]["thermometer"]
        for t in sorted(self.thermometers, key=lambda t: t["id"] != want):
            s = self.bridge.get(t["id"]) or {}
            a, seen = s.get("attributes") or {}, stamp(s.get("last_reported"))
            value = number({"state": a.get("temperature")} if t["weather"] else s)
            if value is None or seen and (now or time.time()) - seen > 6 * 3600:
                continue
            if "F" in str(a.get("temperature_unit" if t["weather"] else "unit_of_measurement") or ""):
                value = (value - 32) / 1.8
            if -45 < value < 55:
                return round(value, 1), t["name"]
        return None, None

    def phone(self):
        """Das gewählte Handy, sonst das einzige."""
        phones = self.bridge.phones()
        want = self.store.settings["notify"]["phone"]
        return next((p for p in phones if p["id"] == want), phones[0] if len(phones) == 1 else None)

    def android_auto(self, now):
        """Akkustand, den die Companion App über Android Auto aus dem Auto liest. Höchstens zwei Tage alt."""
        best = None
        for phone in self.bridge.phones():
            ids = phone["auto"]
            soc_s = self.bridge.get(ids.get("car_battery"))
            soc, ts = number(soc_s or {}), stamp((soc_s or {}).get("last_reported"))
            if soc is None or not ts or not 0 < soc <= 100:
                continue
            key, seen = "auto_" + phone["id"], self.store.get("auto_" + phone["id"])
            if self.bridge.restored(ids["car_battery"], ts):
                if not seen or seen["soc"] != soc:
                    continue
                ts = seen["ts"]
            elif not seen or seen["soc"] != soc or ts - seen["ts"] > 240:
                self.store.put(key, {"soc": soc, "ts": ts})
            if now - ts > 2 * 86400:
                continue
            if best and best["ts"] >= ts:
                continue

            def value(key):
                s = self.bridge.get(ids.get(key))
                return km(number(s or {}), (s or {}).get("attributes", {}).get("unit_of_measurement"))

            status = str((self.bridge.get(ids.get("car_charging_status")) or {}).get("state", "")).lower()
            best = {"soc": soc, "ts": ts, "range": value("car_range_remaining"), "odo": value("car_odometer"),
                    "charging": None if status in ("", "unknown", "unavailable") else status in ("charging", "on", "true")}
        return best

    def _pick(self, now):
        want = self.store.settings["car"]["device"]
        if want in self.cars:
            return self.cars[want]

        def fresh(car):
            got = read(car, self.bridge, now)
            return (got["soc"] is not None, car["source"] == "pleos", got["ts"] or 0)

        return max(self.cars.values(), key=fresh) if self.cars else None

    def _twin(self, car, seen, now):
        """Dasselbe Auto aus der anderen Integration. Der Kilometerstand verrät, ob es wirklich dasselbe ist."""
        for other in self.cars.values():
            if other["source"] != car["source"]:
                got = read(other, self.bridge, now)
                if got["soc"] is not None and (got["odo"] is None or seen["odo"] is None or abs(got["odo"] - seen["odo"]) < 300):
                    return got
        return None

    def zone_home(self):
        a = (self.bridge.get("zone.home") or {}).get("attributes", {})
        if a.get("latitude") is None:
            return None
        return {"lat": a["latitude"], "lon": a["longitude"], "radius": max(150, a.get("radius") or 100)}

    def tracker(self, entity_id):
        """Position eines Handys: (lat, lon, Zeit, Genauigkeit)."""
        s = self.bridge.get(entity_id)
        if not s:
            return None
        a = s["attributes"]
        if a.get("latitude") is None:
            return None
        return a["latitude"], a["longitude"], stamp(s.get("last_updated")) or 0, a.get("gps_accuracy") or 50

    def linked(self):
        """Hängt das gewählte Handy gerade an Android Auto?"""
        s = self.bridge.get(((self.phone() or {}).get("auto") or {}).get("android_auto"))
        return bool(s) and s["state"] == "on"

    def reported(self, entity_id):
        """Letzte Meldung eines Handys, auch wenn sich der Ort nicht geändert hat."""
        return stamp((self.bridge.get(entity_id) or {}).get("last_reported"))

    # ---------- Verlauf ----------

    def record(self, s, now):
        if s["soc"] is None or not s["soc_ts"]:
            return
        ts = int(s["soc_ts"])
        last = self.store.one("SELECT * FROM readings ORDER BY ts DESC LIMIT 1")
        if last and ts <= last["ts"]:
            return
        lat, lon = s["lat"], s["lon"]
        self.store.run("INSERT OR IGNORE INTO readings VALUES(?,?,?,?,?,?,?,?,?)",
                       (ts, s["soc"], s["odo"], s["range"], int(bool(s["charging"])), int(bool(s["plugged"])), s["temp"], lat, lon))
        self.store.run("DELETE FROM readings WHERE ts < ?", (int(now) - 5 * 366 * 86400,))
        if last and last["soc"] is not None:
            self._charges(last, s, ts)
            if self.journal:
                self.journal.feed(last, s, ts)
        self._exact(s)

    def _charges(self, last, s, ts):
        """Ladevorgang aus dem Verlauf ableiten: Akkustand steigt."""
        open_ = self.store.get("open_charge")
        rising = s["soc"] - last["soc"]
        if open_ is None and (s["charging"] or rising >= 2):
            open_ = {"start": last["ts"] if rising >= 2 else ts, "soc0": last["soc"] if rising >= 2 else s["soc"], "lat": s["lat"] or last["lat"],
                     "lon": s["lon"] or last["lon"], "peak_kw": 0, "end": ts, "soc1": s["soc"]}
            if self.providers and open_["lat"] is not None:
                self.providers.learn(open_["lat"], open_["lon"])
        if open_ is None:
            return
        open_["peak_kw"] = max(open_["peak_kw"], s["power_kw"] or 0)
        if s["soc"] >= open_["soc1"]:
            open_["soc1"] = s["soc"]
            if rising > 0:
                open_["end"] = ts
        moved = s["odo"] is not None and last["odo"] is not None and s["odo"] - last["odo"] > 0.5
        if s["charging"] and not moved:
            self.store.put("open_charge", open_)
            return
        self.store.drop("open_charge")
        if open_["soc1"] - open_["soc0"] >= 2:
            self.add_charge(open_["start"], open_["end"], open_["soc0"], open_["soc1"], lat=open_["lat"], lon=open_["lon"], peak=open_["peak_kw"])

    def _exact(self, s):
        """Fertiger Ladevorgang, den die Integration mitgeschrieben hat."""
        a = s.get("last_session") or {}
        start, end = stamp(a.get("started_at")), stamp(a.get("ended_at"))
        if not start or not end or a.get("start_soc") is None or a.get("end_soc") is None:
            return
        self.add_charge(int(start), int(end), a["start_soc"], a["end_soc"], kwh=a.get("battery_energy_kwh"), lat=s["lat"], lon=s["lon"],
                        peak=a.get("average_input_power_kw") or 0, exact=True)

    def place(self, lat, lon, dc=True):
        """(Name, Säule oder None) zu einer Position."""
        if lat is None or lon is None:
            return "Unbekannt", None
        home = self.zone_home()
        if home and dist((lat, lon), (home["lat"], home["lon"])) <= home["radius"] + 100:
            return "Zuhause", None
        station = self.providers.nearest_known(lat, lon, dc=dc) if self.providers else None
        if station:
            return station["name"], station
        for p in self.store.settings["places"]:
            if dist((lat, lon), (p["lat"], p["lon"])) < 300:
                return p["name"], None
        return "Unterwegs", None

    def add_charge(self, start, end, soc0, soc1, kwh=None, lat=None, lon=None, peak=0, exact=False):
        cap = self.store.settings["car"]["usable_kwh"]
        if soc1 - soc0 < 1:
            return None
        near = self.store.one("SELECT * FROM charges WHERE start < ? AND end > ? ORDER BY abs(start-?) LIMIT 1", (end + 900, start - 1800, start))
        hours = max(0.05, (end - start) / 3600)
        kwh = kwh or (soc1 - soc0) / 100 * cap
        dc = peak > 13 or kwh / hours > 13
        kwh_in = kwh / (energy.DC_LOSS if dc else energy.AC_LOSS)
        if near:
            if near["exact"] or not exact:
                return near["id"]
            keep = near["edited"]
            self.store.run("UPDATE charges SET key=?, start=?, end=?, soc0=?, soc1=?, kwh=?, kwh_in=CASE WHEN ? THEN kwh_in ELSE ? END, exact=1 WHERE id=?",
                           (f"x{start}", start, end, soc0, soc1, kwh, keep, kwh_in, near["id"]))
            return near["id"]
        place, station = self.place(lat, lon, dc)
        station = station or {}
        offer = prices.offer(self.store.settings, place, station.get("kw") or (100 if dc else 11), start, station.get("tar") or (), station.get("land") or "DE")
        ct, label = round(prices.cost(offer, kwh_in, (end - start) / 60) / kwh_in * 100, 1), offer["how"]
        self.store.run("INSERT OR IGNORE INTO charges(key,start,end,soc0,soc1,kwh,kwh_in,place,lat,lon,ct,exact,label) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
                       (("x" if exact else "r") + str(start), start, end, soc0, soc1, kwh, kwh_in, place, lat, lon, ct, int(exact), label))
        return self.store.one("SELECT id FROM charges ORDER BY id DESC LIMIT 1")["id"]

    # ---------- Verbrauch ----------

    def add_drive(self, start, end, km_, kwh, model, temp, name):
        """Eine begleitete Fahrt. Zum Lernen zählt sie nur, wenn sie nicht im Fahrtenbuch steht."""
        if km_ <= 0 or model <= 0 or not 0.4 < kwh / model < 2.5:
            return
        self.store.run("INSERT INTO drives(start,end,km,kwh,model,temp,name) VALUES(?,?,?,?,?,?,?)", (int(start), int(end), km_, kwh, model, temp, name))

    def factor(self):
        """Verbrauch je Kilometer gegenüber dem Modell."""
        return self.learner.factors()[0]

    def start(self):
        """Aufschlag je Losfahren gegenüber dem Modell."""
        return self.learner.factors()[1]

    def doubt(self):
        """So viel mehr Verbrauch als berechnet ist auf einer langen Fahrt noch gut möglich, als Anteil."""
        if self.store.settings["consumption"]["mode"] == "manual":
            return 0.1
        return max(0.08, min(0.25, self.learner.learned().error(20.0, energy.start_kwh(self.warmth))))

    @property
    def warmth(self):
        """Außentemperatur zum Rechnen."""
        temp = (self.state or {}).get("temp")
        return 10.0 if temp is None else temp

    def consumption(self, now=None):
        """Verbrauch der letzten 30 Tage aus dem Verlauf, dazu die eigene Reichweite."""
        now = now or time.time()
        cap, soc, kmh = self.learner.cap, (self.state or {}).get("soc"), self.store.settings["plan"]["cruise_kmh"]
        used, km_ = self.learner.once("month", lambda: self._used(int(now) - 30 * 86400))
        daily, (way, off), (drive, start) = self.learner.everyday(self.warmth), self.learner.motorway(self.warmth, kmh), self.learner.factors()
        got = self.learner.learned()
        return {
            "per100": round(used / 100 * cap / km_ * 100, 1) if km_ >= 20 and used >= 5 else None, "km": round(km_),
            "range_mixed": None if soc is None else round(soc / 100 * cap / daily["per100"] * 100),
            "range_motorway": None if soc is None else round(max(0.0, soc / 100 * cap - off) / way * 100),
            "mixed": round(daily["per100"], 1), "motorway": round(way, 1), "factor": round(drive, 3), "start": round(start, 2), "trips": got.n, "learned_km": round(got.km),
            "auto": self.store.settings["consumption"]["mode"] == "auto", "parts": {k: round(daily[k], 1) for k in ("drive", "start", "stand")},
        }

    def usage(self):
        """Alles für die Seite „Verbrauch“."""
        got = self.learner.view(self.warmth, self.store.settings["plan"]["cruise_kmh"])
        real = self.consumption()
        return got | {"known": (self.state or {}).get("temp") is not None, "src": (self.state or {}).get("temp_src"), "month": real["per100"], "month_km": real["km"]}

    def _used(self, since):
        """(Prozentpunkte, Kilometer) seit einem Zeitpunkt, ohne das Laden."""
        rows = self.store.rows("SELECT ts, soc, odo FROM readings WHERE ts > ? AND odo IS NOT NULL ORDER BY ts", (since,))
        used = km_ = 0.0
        for a, b in zip(rows, rows[1:]):
            if b["soc"] <= a["soc"]:
                used += a["soc"] - b["soc"]
                km_ += max(0.0, b["odo"] - a["odo"])
        return used, km_

    def leasing(self, now=None):
        lease = self.store.settings["leasing"]
        if not lease["start"]:
            return None
        now = now or time.time()
        today = dt.datetime.fromtimestamp(now, TZ).date()
        start = dt.date.fromisoformat(lease["start"])
        month = start.month - 1 + int(lease["months"])
        end = dt.date(start.year + month // 12, month % 12 + 1, min(start.day, 28))
        days, total_days = (today - start).days, (end - start).days
        total = lease["km_per_year"] * lease["months"] / 12
        odo = (self.state or {}).get("odo")
        if odo is None:
            row = self.store.one("SELECT odo FROM readings WHERE odo IS NOT NULL ORDER BY ts DESC LIMIT 1")
            odo = row["odo"] if row else None
        out = {"start": lease["start"], "end": end.isoformat(), "total": round(total), "days": days, "days_total": total_days, "odo": odo, "driven": None}
        if odo is None or days < 0:
            return out
        driven = max(0.0, odo - lease["start_km"])
        allowed = total * min(1.0, (days + 1) / total_days)
        out |= {"driven": round(driven), "allowed": round(allowed), "ahead": round(allowed - driven), "left": round(total - driven),
                "per_week_left": round(max(0.0, total - driven) / max(1, total_days - days) * 7)}
        if days >= 14:
            projected = driven / (days + 1) * total_days
            out |= {"projected": round(projected)} | settle(lease, projected, total)
        return out

    def charge_stats(self, now=None):
        now = now or time.time()
        first = dt.datetime.fromtimestamp(now, TZ).date().replace(day=1)
        month0 = int(dt.datetime(first.year, first.month, 1, tzinfo=TZ).timestamp())

        def total(rows):
            kwh = sum(r["kwh_in"] or 0 for r in rows)
            euro = sum((r["kwh_in"] or 0) * (r["ct"] or 0) / 100 for r in rows)
            home = sum(r["kwh_in"] or 0 for r in rows if (r["place"] or "") == "Zuhause")
            return {"n": len(rows), "kwh": round(kwh, 1), "euro": round(euro, 2), "home": round(home / kwh * 100) if kwh else 0,
                    "ct": round(euro / kwh * 100, 1) if kwh else None}

        rows = self.store.rows("SELECT * FROM charges ORDER BY start DESC")
        months = {}
        for r in rows:
            d = dt.datetime.fromtimestamp(r["start"], TZ)
            months.setdefault(f"{d.year}-{d.month:02d}", []).append(r)
        return {"month": total([r for r in rows if r["start"] >= month0]), "all": total(rows),
                "months": [{"key": k} | total(v) for k, v in sorted(months.items())][-12:]}


def settle(lease, projected, total):
    """Mehr- oder Minderkilometer am Vertragsende. Innerhalb der Toleranz ist nichts fällig, darüber zählt jeder Kilometer."""
    diff = projected - total
    if diff > lease["tolerance_km"]:
        return {"verdict": "over", "diff": round(diff), "euro": round(diff * lease["over_ct"] / 100)}
    if -diff > lease["tolerance_km"]:
        return {"verdict": "under", "diff": round(diff), "euro": round(min(-diff, lease["under_max_km"]) * lease["under_ct"] / 100)}
    return {"verdict": "fits", "diff": round(diff), "euro": 0}
