"""Gemeinsame Basis der Entitäten."""

from homeassistant.core import callback
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity import Entity

from .const import DOMAIN, NAME, SIGNAL, VERSION


class IoniqEntity(Entity):
    _attr_has_entity_name = True
    _attr_should_poll = False

    def __init__(self, hub, entry_id, key, name, value):
        self.hub, self._value = hub, value
        self._attr_unique_id = f"{entry_id}_{key}"
        self._attr_name = name
        self._attr_device_info = DeviceInfo(identifiers={(DOMAIN, entry_id)}, name=NAME, manufacturer="Eigenbau", sw_version=VERSION,
                                            entry_type=DeviceEntryType.SERVICE)

    async def async_added_to_hass(self):
        self.async_on_remove(async_dispatcher_connect(self.hass, SIGNAL, self._changed))

    @callback
    def _changed(self):
        self.async_write_ha_state()
