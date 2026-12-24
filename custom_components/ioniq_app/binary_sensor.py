"""Läuft eine Fahrt, muss vor der nächsten noch geladen werden?"""

from homeassistant.components.binary_sensor import BinarySensorEntity

from .entity import IoniqEntity


async def async_setup_entry(hass, entry, async_add_entities):
    hub = entry.runtime_data
    async_add_entities([TripActive(hub, entry.entry_id, "trip", "Fahrt", lambda h: h.trip.active), ChargeNeeded(hub, entry.entry_id, "charge_needed", "Laden nötig", lambda h: h.agenda.need() is not None)])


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


class ChargeNeeded(IoniqEntity, BinarySensorEntity):
    """An, wenn der Akku für die Termine der nächsten zwei Tage nicht reicht."""

    _attr_icon = "mdi:battery-alert-variant-outline"
    _unrecorded_attributes = frozenset({"title", "text", "to", "need", "place"})

    @property
    def is_on(self):
        return self._value(self.hub)

    @property
    def extra_state_attributes(self):
        c = self.hub.agenda.need()
        return {k: c[k] for k in ("title", "text", "to", "need", "place", "day")} if c else None
