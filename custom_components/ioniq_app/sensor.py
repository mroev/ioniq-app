"""Zahlen aus der App für Dashboards und Automationen."""

import datetime as dt

from homeassistant.components.sensor import SensorDeviceClass, SensorEntity, SensorStateClass

from .entity import IoniqEntity
from .fuel import KINDS
from .opendata import CREDIT

M, T = SensorStateClass.MEASUREMENT, SensorStateClass.TOTAL


def lease(key):
    return lambda h: (h.car.leasing() or {}).get(key)


def usage(key):
    return lambda h: h.car.consumption().get(key)


def month(key):
    return lambda h: h.car.charge_stats()["month"][key]


def trip(key):
    return lambda h: h.trip.view().get(key) if h.trip.active else None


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
    ("cost_month", "Ladekosten im Monat", month("euro"), "EUR", SensorDeviceClass.MONETARY, T, "mdi:cash", 2),
    ("energy_month", "Geladen im Monat", month("kwh"), "kWh", SensorDeviceClass.ENERGY, T, "mdi:ev-station", 1),
    ("trip_stop", "Nächster Ladestopp", stop("name"), None, None, None, "mdi:ev-station", None),
    ("trip_stop_km", "Strecke bis zum Ladestopp", stop("km"), "km", SensorDeviceClass.DISTANCE, None, "mdi:map-marker-distance", 0),
    ("trip_arrival", "Akku bei Ankunft", trip("arrival_soc"), "%", SensorDeviceClass.BATTERY, None, None, 0),
    ("trip_eta", "Ankunft", eta, None, SensorDeviceClass.TIMESTAMP, None, "mdi:flag-checkered", None),
)


async def async_setup_entry(hass, entry, async_add_entities):
    hub = entry.runtime_data
    async_add_entities([*(IoniqSensor(hub, entry.entry_id, *row) for row in SENSORS), *(PriceSensor(hub, entry.entry_id, k, n) for k, n in KINDS.items()),
                        StationSensor(hub, entry.entry_id), ChargerPriceSensor(hub, entry.entry_id), ChargerSensor(hub, entry.entry_id)])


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


class PriceSensor(IoniqSensor):
    """Günstigster Preis einer Sorte im Umkreis."""

    _unrecorded_attributes = frozenset({"address", "km", "lat", "lon"})

    def __init__(self, hub, entry_id, kind, name):
        super().__init__(hub, entry_id, f"fuel_{kind}", f"{name} am günstigsten", lambda h: (h.fuel.cheapest(kind) or {}).get(kind), "€/L", None, M, "mdi:gas-station", 3)
        self.kind = kind

    @property
    def extra_state_attributes(self):
        s = self.hub.fuel.cheapest(self.kind)
        return {"station": s["name"], "address": ", ".join(x for x in (s["street"], s["place"]) if x), "km": s["km"], "lat": s["lat"], "lon": s["lon"]} if s else None


class StationSensor(IoniqSensor):
    """Alle Tankstellen im Umkreis, für Karte und Liste. Die Liste landet nicht in der Datenbank."""

    _unrecorded_attributes = frozenset({"stations", "updated", "near", "error"})

    def __init__(self, hub, entry_id):
        super().__init__(hub, entry_id, "fuel_stations", "Tankstellen offen", lambda h: h.fuel.view()["open"] if h.fuel.stations else None, None, None, M, "mdi:gas-station", 0)

    @property
    def extra_state_attributes(self):
        f = self.hub.fuel
        return {"stations": [{k: v for k, v in s.items() if k != "id"} for s in f.stations], "updated": dt.datetime.fromtimestamp(f.ts, dt.UTC).isoformat() if f.ts else None, "near": f.near, "error": f.error}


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
