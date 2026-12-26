"""Zahlen aus der App für Dashboards und Automationen."""

import datetime as dt

from homeassistant.components.sensor import SensorDeviceClass, SensorEntity, SensorStateClass

from .agenda import clock_text
from .entity import IoniqEntity
from .fuel import KINDS
from .opendata import CREDIT

M, T, UP = SensorStateClass.MEASUREMENT, SensorStateClass.TOTAL, SensorStateClass.TOTAL_INCREASING


def lease(key):
    return lambda h: (h.car.leasing() or {}).get(key)


def usage(key):
    return lambda h: h.car.consumption().get(key)


def month(key):
    return lambda h: h.car.charge_stats()["month"][key]


def trip(key):
    return lambda h: h.trip.view().get(key) if h.trip.active else None


def better(h):
    """Der offene Vorschlag für eine bessere Route."""
    return h.trip.view().get("offer") if h.trip.active else None


def stop(key):
    return lambda h: (h.trip.view().get("next") or {}).get(key) if h.trip.active else None


def eta(h):
    t = h.trip.view().get("eta") if h.trip.active else None
    return dt.datetime.fromtimestamp(t, dt.UTC).replace(second=0, microsecond=0) if t else None


SENSORS = (
    ("leasing_ahead", "Leasing Vorsprung", lease("ahead"), "km", SensorDeviceClass.DISTANCE, M, "mdi:road-variant", 0),
    ("leasing_allowed", "Leasing erlaubt bis heute", lease("allowed"), "km", SensorDeviceClass.DISTANCE, M, "mdi:calendar-check", 0),
    ("leasing_driven", "Leasing gefahren", lease("driven"), "km", SensorDeviceClass.DISTANCE, M, "mdi:car-clock", 0),
    ("leasing_projected", "Leasing Prognose", lease("projected"), "km", SensorDeviceClass.DISTANCE, M, "mdi:chart-line", 0),
    ("range_mixed", "Reichweite Alltag", usage("range_mixed"), "km", SensorDeviceClass.DISTANCE, M, "mdi:map-marker-distance", 0),
    ("range_motorway", "Reichweite Autobahn", usage("range_motorway"), "km", SensorDeviceClass.DISTANCE, M, "mdi:highway", 0),
    ("per100", "Verbrauch 30 Tage", usage("per100"), "kWh/100km", None, M, "mdi:leaf", 1),
    ("km_today", "Gefahren heute", lambda h: h.journal.today(), "km", SensorDeviceClass.DISTANCE, UP, "mdi:counter", 0),
    ("km_week", "Gefahren in der Woche", lambda h: h.journal.week(), "km", SensorDeviceClass.DISTANCE, UP, "mdi:counter", 0),
    ("km_month", "Gefahren im Monat", lambda h: h.journal.month(), "km", SensorDeviceClass.DISTANCE, UP, "mdi:counter", 0),
    ("cost_month", "Ladekosten im Monat", month("euro"), "EUR", SensorDeviceClass.MONETARY, T, "mdi:cash", 2),
    ("energy_month", "Geladen im Monat", month("kwh"), "kWh", SensorDeviceClass.ENERGY, T, "mdi:ev-station", 1),
    ("trip_stop", "Nächster Ladestopp", stop("name"), None, None, None, "mdi:ev-station", None),
    ("trip_stop_km", "Strecke bis zum Ladestopp", stop("km"), "km", SensorDeviceClass.DISTANCE, None, "mdi:map-marker-distance", 0),
    ("trip_arrival", "Akku bei Ankunft", trip("arrival_soc"), "%", SensorDeviceClass.BATTERY, None, None, 0),
    ("trip_eta", "Ankunft", eta, None, SensorDeviceClass.TIMESTAMP, None, "mdi:flag-checkered", None),
)


async def async_setup_entry(hass, entry, async_add_entities):
    hub = entry.runtime_data
    async_add_entities([*(IoniqSensor(hub, entry.entry_id, *row) for row in SENSORS), *(PriceSensor(hub, entry.entry_id, k, n, home) for home in (False, True) for k, n in KINDS.items()),
                        UsageSensor(hub, entry.entry_id), StationSensor(hub, entry.entry_id), StationSensor(hub, entry.entry_id, True), ChargerPriceSensor(hub, entry.entry_id), ChargerSensor(hub, entry.entry_id), LeaveSensor(hub, entry.entry_id),
                        LinkSensor(hub, entry.entry_id), OfferSensor(hub, entry.entry_id), *(TargetSensor(hub, entry.entry_id, *row) for row in TARGETS)])


class IoniqSensor(IoniqEntity, SensorEntity):
    def __init__(self, hub, entry_id, key, name, value, unit, device_class, state_class, icon, digits):
        super().__init__(hub, entry_id, key, name, value)
        self._attr_native_unit_of_measurement = unit
        self._attr_device_class = device_class
        self._attr_state_class = state_class
        self._attr_icon = icon
        self._attr_suggested_display_precision = digits

    @property
    def native_value(self):
        return self._value(self.hub)


class UsageSensor(IoniqSensor):
    """Verbrauch im Alltag beim Wetter von jetzt, gelernt aus den eigenen Fahrten."""

    _unrecorded_attributes = frozenset({"fahren", "losfahren", "stand", "autobahn", "fahrten"})

    def __init__(self, hub, entry_id):
        super().__init__(hub, entry_id, "per100_daily", "Verbrauch Alltag", usage("mixed"), "kWh/100km", None, M, "mdi:leaf-circle-outline", 1)

    @property
    def extra_state_attributes(self):
        u = self.hub.car.consumption()
        return {"fahren": u["parts"]["drive"], "losfahren": u["parts"]["start"], "stand": u["parts"]["stand"], "autobahn": u["motorway"], "fahrten": u["trips"]}


class PriceSensor(IoniqSensor):
    """Günstigster Preis einer Sorte im Umkreis."""

    _unrecorded_attributes = frozenset({"address", "km", "lat", "lon"})

    def __init__(self, hub, entry_id, kind, name, home=False):
        super().__init__(hub, entry_id, f"fuel_home_{kind}" if home else f"fuel_{kind}", f"{name} um Zuhause" if home else f"{name} am günstigsten", lambda h: (h.fuel.cheapest(kind, home) or {}).get(kind), "€/L", None, M, "mdi:gas-station", 3)
        self.kind, self.home = kind, home

    @property
    def extra_state_attributes(self):
        f = self.hub.fuel
        s = f.cheapest(self.kind, self.home)
        if not s:
            return None
        out = {"station": s["name"], "address": ", ".join(x for x in (s["street"], s["place"]) if x), "km": s["km"], "lat": s["lat"], "lon": s["lon"]}
        if self.home:
            usual = f.usual(self.kind)
            out |= {"place": s["place"], "usual": usual, "saving_ct": round((usual - s[self.kind]) * 100, 1) if usual else None}
        return out


class StationSensor(IoniqSensor):
    """Alle Tankstellen im Umkreis, für Karte und Liste. Die Liste landet nicht in der Datenbank."""

    _unrecorded_attributes = frozenset({"stations", "updated", "near", "error"})

    def __init__(self, hub, entry_id, home=False):
        super().__init__(hub, entry_id, "fuel_home_stations" if home else "fuel_stations", "Tankstellen um Zuhause" if home else "Tankstellen offen",
                         lambda h: sum(s["open"] for s in self._list()) if self._list() else None, None, None, M, "mdi:gas-station", 0)
        self.home = home

    def _list(self):
        return self.hub.fuel.home if self.home else self.hub.fuel.stations

    @property
    def extra_state_attributes(self):
        f = self.hub.fuel
        return {"stations": [{k: v for k, v in s.items() if k != "id"} for s in self._list()], "updated": dt.datetime.fromtimestamp(f.ts, dt.UTC).isoformat() if f.ts else None, "near": "home" if self.home else f.near, "error": f.error}


class ChargerPriceSensor(IoniqSensor):
    """Günstigster offener Schnelllader im Umkreis."""

    _unrecorded_attributes = frozenset({"address", "km", "lat", "lon", "kw", "points", "opening"})

    def __init__(self, hub, entry_id):
        super().__init__(hub, entry_id, "charger_price", "Laden am günstigsten", lambda h: (h.chargers.cheapest() or {}).get("ct"), "ct/kWh", None, M, "mdi:ev-station", 0)

    @property
    def extra_state_attributes(self):
        s = self.hub.chargers.cheapest()
        return {"station": s["name"], "address": s["addr"], "with": s["how"], "km": s["km"], "kw": s["kw"], "points": s["count"], "opening": s["open"][1], "lat": s["lat"], "lon": s["lon"]} if s else None


class ChargerSensor(IoniqSensor):
    """Schnelllader im Umkreis, für Karte und Liste. Die Liste landet nicht in der Datenbank."""

    _unrecorded_attributes = frozenset({"stations", "updated", "near", "credit"})

    def __init__(self, hub, entry_id):
        super().__init__(hub, entry_id, "charger_count", "Schnelllader offen", lambda h: sum(r["open"][0] == 2 for r in h.chargers.rows) if h.chargers.rows else None, None, None, M, "mdi:ev-station", 0)

    @property
    def extra_state_attributes(self):
        c = self.hub.chargers
        keep = ("name", "addr", "lat", "lon", "kw", "count", "ct", "how", "sure", "km", "min", "eur")
        return {"stations": [{k: r[k] for k in keep} | {"open": r["open"][0] == 2} for r in c.rows[:60]], "updated": dt.datetime.fromtimestamp(c.ts, dt.UTC).isoformat() if c.ts else None, "near": c.at, "credit": CREDIT}


class LeaveSensor(IoniqSensor):
    """Wann ich zum nächsten Termin losfahren muss."""

    _unrecorded_attributes = frozenset({"text", "url", "place", "km", "minutes", "delay", "charging", "soc"})

    def __init__(self, hub, entry_id):
        super().__init__(hub, entry_id, "leave", "Losfahren", self._leave, None, SensorDeviceClass.TIMESTAMP, None, "mdi:clock-start", None)

    @staticmethod
    def _leave(h):
        row = h.agenda.next()
        return dt.datetime.fromtimestamp(row["leave"], dt.UTC).replace(second=0, microsecond=0) if row else None

    @property
    def extra_state_attributes(self):
        row = self.hub.agenda.next()
        return {"title": row["title"], "start": dt.datetime.fromtimestamp(row["start"], dt.UTC).isoformat(), "place": row["place"], "km": row["km"], "minutes": row["min"], "delay": row["delay"],
                "charging": row["charge_min"], "soc": row["soc1"], "url": row["gmaps"], "text": self.hub.agenda.text(row)} if row else None


class LinkSensor(IoniqSensor):
    """Verbindungen, die gerade nichts liefern."""

    _unrecorded_attributes = frozenset({"list", "fine"})

    def __init__(self, hub, entry_id):
        super().__init__(hub, entry_id, "links", "Verbindungen gestört", lambda h: len(h.guard.bad), None, None, M, "mdi:lan-disconnect", 0)

    @property
    def extra_state_attributes(self):
        v = self.hub.guard.view()
        return {"fine": v["fine"], "list": v["bad"]}


class OfferSensor(IoniqSensor):
    """Bessere Route während der Fahrt, etwa für eigene Automationen."""

    _unrecorded_attributes = frozenset({"why", "minutes", "euro", "arrival", "soc", "road", "station"})

    def __init__(self, hub, entry_id):
        super().__init__(hub, entry_id, "offer", "Bessere Route", lambda h: (better(h) or {}).get("text", "")[:250] or None, None, None, None, "mdi:map-marker-path", None)

    @property
    def extra_state_attributes(self):
        o = better(self.hub)
        return {"why": o.get("why", ""), "minutes": o["min"], "euro": o["eur"], "arrival": dt.datetime.fromtimestamp(o["eta"], dt.UTC).isoformat(), "soc": o["soc"], "road": o["road"], "station": o["name"]} if o else None


def charger_text(r):
    return f"{r['name']}, {r['ct']:.0f} ct, {r['km']:.0f} km"[:250]


def next_stop(h):
    """Der nächste Ladestopp oder das nächste Zwischenziel der laufenden Fahrt."""
    return h.trip.view().get("next") if h.trip.active else None


def stop_text(r):
    return (f"{r['name']} in {r['km']:.0f} km, bis {r['goal']} % laden" if r["kind"] == "stop" else f"{r['name']} in {r['km']:.0f} km")[:250]


TARGETS = (
    ("target_stop", "Ziel: nächster Halt", next_stop, stop_text, "mdi:map-marker-path"),
    ("target_best", "Ziel: beste Säule", lambda h: h.chargers.best(), charger_text, "mdi:ev-station"),
    ("target_cheap", "Ziel: günstigste Säule", lambda h: h.chargers.cheapest(), charger_text, "mdi:ev-station"),
    ("target_next", "Ziel: nächster Termin", lambda h: h.agenda.next(), lambda r: f"{r['title'][:200]}, los um {clock_text(r['leave'])}", "mdi:calendar-clock"),
)


class TargetSensor(IoniqSensor):
    """Ort zum Hinfahren. Android Auto zeigt unter Navigation alle Sensoren mit Koordinaten und startet beim Antippen die Navigation."""

    _unrecorded_attributes = frozenset({"latitude", "longitude", "address"})

    def __init__(self, hub, entry_id, key, name, pick, text, icon):
        super().__init__(hub, entry_id, key, name, lambda h: text(pick(h)) if pick(h) else None, None, None, None, icon, None)
        self._pick = pick

    @property
    def extra_state_attributes(self):
        r = self._pick(self.hub)
        return {"latitude": r["lat"], "longitude": r["lon"], "address": r.get("addr") or r.get("text") or ""} if r else None
