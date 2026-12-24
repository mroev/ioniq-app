"""Zahlen aus der App für Dashboards und Automationen."""

import datetime as dt

from homeassistant.components.sensor import SensorDeviceClass, SensorEntity, SensorStateClass

from .entity import IoniqEntity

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
    async_add_entities(IoniqSensor(entry.runtime_data, entry.entry_id, *row) for row in SENSORS)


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
