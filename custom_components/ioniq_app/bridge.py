"""Alles, was mit Home Assistant spricht: Zustände, Registry, Mitteilungen."""

import logging

from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.helpers.network import NoURLAvailableError, get_url
from homeassistant.util import slugify

LOG = logging.getLogger(__name__)
# Werte, die die Companion App über Android Auto direkt aus dem Auto liest
CAR_DOMAINS = ("pleos_vehicle_data", "kia_uvo")
AUTO_KEYS = ("car_battery", "car_range_remaining", "car_odometer", "car_charging_status", "car_speed")


class BridgeError(Exception):
    pass


class Bridge:
    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self._booted = not hass.is_running
        self._first = {}

    def restored(self, entity_id, ts):
        """Nach einem Neustart stellt HA alte Handywerte mit frischem Zeitstempel wieder her. Echt ist erst die nächste Meldung."""
        return self._booted and self._first.setdefault(entity_id, ts) == ts

    @property
    def app_url(self):
        try:
            base = get_url(self.hass, allow_internal=False, prefer_external=True)
        except NoURLAvailableError:
            base = ""
        return base.rstrip("/") + "/ioniq"

    def get(self, entity_id):
        """Zustand als einfaches Wörterbuch, passend zu car.read()."""
        s = self.hass.states.get(entity_id) if entity_id else None
        if s is None:
            return None
        return {"state": s.state, "attributes": s.attributes, "last_updated": s.last_updated.isoformat(), "last_reported": s.last_reported.isoformat()}

    def registry(self):
        """Entitäten und Gerätenamen der Auto-Integrationen."""
        devices, entities, names, out = dr.async_get(self.hass), er.async_get(self.hass), {}, []
        for domain in CAR_DOMAINS:
            for entry in self.hass.config_entries.async_entries(domain):
                names |= {d.id: d.name_by_user or d.name or "" for d in dr.async_entries_for_config_entry(devices, entry.entry_id)}
                out += [{"entity_id": e.entity_id, "platform": e.platform, "unique_id": e.unique_id, "device_id": e.device_id, "disabled_by": e.disabled_by}
                        for e in er.async_entries_for_config_entry(entities, entry.entry_id)]
        return out, names

    def phones(self):
        """Handys mit Companion App: Name, Standort und Werte aus Android Auto."""
        entities = er.async_get(self.hass)
        out = []
        for entry in self.hass.config_entries.async_entries("mobile_app"):
            name = entry.data.get("device_name") or entry.title
            phone = {"id": slugify(name), "name": entry.title or name, "tracker": None, "auto": {}}
            if not self.hass.services.has_service("notify", f"mobile_app_{phone['id']}"):
                phone["push"] = False
            for e in er.async_entries_for_config_entry(entities, entry.entry_id):
                if e.domain == "device_tracker":
                    phone["tracker"] = e.entity_id
                for key in AUTO_KEYS:
                    if e.unique_id.endswith("_" + key) and not e.disabled_by:
                        phone["auto"][key] = e.entity_id
            out.append(phone)
        return sorted(out, key=lambda p: p["name"].lower())

    async def notify(self, phone, title, message, data=None):
        body = {"message": message, "data": {"ttl": 0, "priority": "high"} | (data or {})}
        if title:
            body["title"] = title
        service = f"mobile_app_{phone}"
        if not self.hass.services.has_service("notify", service):
            raise BridgeError("Das Handy ist in Home Assistant nicht mehr angemeldet")
        try:
            await self.hass.services.async_call("notify", service, body, blocking=True)
        except (HomeAssistantError, ValueError) as err:
            raise BridgeError(str(err)) from err

    async def command(self, phone, message, data):
        await self.notify(phone, None, message, data)
