"""Fahrt läuft: ja oder nein."""

from homeassistant.components.binary_sensor import BinarySensorEntity

from .entity import IoniqEntity


async def async_setup_entry(hass, entry, async_add_entities):
    async_add_entities([TripActive(entry.runtime_data, entry.entry_id, "trip", "Fahrt", lambda h: h.trip.active)])


class TripActive(IoniqEntity, BinarySensorEntity):
    _attr_icon = "mdi:navigation-variant"

    @property
    def is_on(self):
        return self._value(self.hub)

    @property
    def extra_state_attributes(self):
        if not self.hub.trip.active:
            return None
        v = self.hub.trip.view()
        return {"ziel": v["dest"].get("name"), "akku": v["soc"], "km_rest": v["km_left"], "laedt": v["status"] == "charge"}
