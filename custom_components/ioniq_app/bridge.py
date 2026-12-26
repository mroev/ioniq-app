"""Alles, was mit Home Assistant spricht: Zustände, Registry, Kalender, Mitteilungen."""

import asyncio
import datetime as dt
import logging
import re
import time

from homeassistant.config_entries import SOURCE_REAUTH, ConfigEntryState
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.helpers.network import NoURLAvailableError, get_url
from homeassistant.loader import IntegrationNotFound, async_get_integration
from homeassistant.util import slugify

LOG = logging.getLogger(__name__)
# Werte, die die Companion App über Android Auto direkt aus dem Auto liest
CAR_DOMAINS = ("pleos_vehicle_data", "kia_uvo")
# Wetterstationen im Garten. Von anderen Fühlern zählt nur, was nach draußen klingt
STATIONS = {"weathercloud", "ecowitt", "netatmo", "weatherflow", "weatherflow_cloud", "ambient_station", "ambient_network", "davis_vantage", "weatherlink", "wunderground", "opensensemap"}
OUTDOOR = re.compile(r"outdoor|outside|außen|aussen|draußen|draussen|garten|garden|balkon|terrasse|carport|wetterstation|weather")
INDOOR = re.compile(r"indoor|inside|innen|dew|taupunkt|chill|feel|gefühlt|heat ?index|hitze|apparent|soil|boden|erde|pool|wasser|water|vorlauf|rücklauf|außengerät|cpu|kammer|channel|kanal")
WIND = {"m/s": 1.0, "km/h": 1 / 3.6, "mph": 0.44704, "kn": 0.51444, "ft/s": 0.3048}
BARE = re.compile(r"[\s_:-]*(outdoor|outside|außen)?[\s_-]*temperatur\w*$", re.I)
AUTO_KEYS = ("car_battery", "car_range_remaining", "car_odometer", "car_charging_status", "car_speed", "android_auto")


class BridgeError(Exception):
    pass


class Bridge:
    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self._booted = not hass.is_running
        self._first = {}
        self._sky = 0.0, {}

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

    async def _call(self, domain, service, data, wait):
        try:
            async with asyncio.timeout(wait):
                await self.hass.services.async_call(domain, service, data, blocking=True)
        except TimeoutError:
            raise BridgeError("Hyundai antwortet nicht rechtzeitig") from None
        except (HomeAssistantError, ValueError, KeyError) as err:
            raise BridgeError(str(err) or type(err).__name__) from err

    async def poll(self):
        """Beim Hersteller abholen, was das Auto zuletzt geschickt hat. Es selbst weckt das nicht."""
        jobs = [self._call("pleos_vehicle_data", "refresh", {"config_entry_id": e.entry_id}, 25) for e in self.hass.config_entries.async_entries("pleos_vehicle_data")
                if e.state is ConfigEntryState.LOADED and self.hass.services.has_service("pleos_vehicle_data", "refresh")]
        if self._bluelink("update"):
            jobs.append(self._call("kia_uvo", "update", {}, 40))
        got = await asyncio.gather(*jobs, return_exceptions=True)
        problems = [x for x in got if isinstance(x, BaseException)]
        if problems and len(problems) == len(got):
            raise problems[0]

    def _bluelink(self, service):
        return self.hass.services.has_service("kia_uvo", service) and any(e.state is ConfigEntryState.LOADED for e in self.hass.config_entries.async_entries("kia_uvo"))

    def can_wake(self):
        return self._bluelink("force_update")

    async def wake(self):
        """Bluelink fragt das Auto selbst. Das dauert, dafür ist der Stand danach frisch."""
        await self._call("kia_uvo", "force_update", {}, 120)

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

    def thermometers(self):
        """Wo in Home Assistant die Außentemperatur steht: zuerst die eigene Wetterstation, dann andere Fühler draußen, dann das Wetter."""
        entities, out = er.async_get(self.hass), []
        for s in self.hass.states.async_all("sensor"):
            if s.attributes.get("device_class") != "temperature":
                continue
            e, words = entities.async_get(s.entity_id), f"{s.name} {s.entity_id}".lower().replace("_", " ")
            if INDOOR.search(words) or e and e.platform in (*CAR_DOMAINS, "ioniq_app"):
                continue
            station = bool(e) and e.platform in STATIONS
            if station or OUTDOOR.search(words):
                out.append({"id": s.entity_id, "name": BARE.sub("", s.name) or s.name, "weather": False, "rank": 0 if station else 1})
        out += [{"id": s.entity_id, "name": s.name, "weather": True, "rank": 2} for s in self.hass.states.async_all("weather")]
        return sorted(out, key=lambda t: (t["rank"], t["name"].lower()))

    async def forecast(self):
        """Stündliche Vorhersage aus Home Assistant: {Zeitstempel: (Temperatur in °C, Wind in m/s, woher, Regen in mm)}. Leer, wenn es keine gibt."""
        now = time.time()
        if now - self._sky[0] < 3600:
            return self._sky[1]
        rows = {}
        for s in self.hass.states.async_all("weather"):
            try:
                got = await self.hass.services.async_call("weather", "get_forecasts", {"entity_id": s.entity_id, "type": "hourly"}, blocking=True, return_response=True)
            except (HomeAssistantError, ValueError) as err:
                LOG.info("Vorhersage %s: %s", s.entity_id, err)
                continue
            heat, speed = "F" in str(s.attributes.get("temperature_unit")), WIND.get(s.attributes.get("wind_speed_unit"), 1 / 3.6)
            for f in ((got or {}).get(s.entity_id) or {}).get("forecast") or []:
                if f.get("temperature") is not None:
                    t = (float(f["temperature"]) - 32) / 1.8 if heat else float(f["temperature"])
                    rows[dt.datetime.fromisoformat(f["datetime"]).timestamp()] = t, float(f.get("wind_speed") or 0) * speed, float(f.get("wind_bearing") or 0), float(f.get("precipitation") or 0)
            if rows:
                break
        self._sky = now, rows
        return rows

    def zones(self):
        """Eigene Zonen, ohne das Zuhause."""
        return [{"name": s.name, "lat": s.attributes["latitude"], "lon": s.attributes["longitude"], "radius": s.attributes.get("radius") or 100}
                for s in self.hass.states.async_all("zone") if s.entity_id != "zone.home" and s.attributes.get("latitude") is not None]

    async def events(self, start, end):
        """Termine aus allen Kalendern: {title, place, start, end} mit Zeitstempeln. Ganztägige haben keine Uhrzeit und fehlen.
        None: Gerade antwortet kein Kalender, etwa kurz nach dem Start."""
        when = {"start_date_time": dt.datetime.fromtimestamp(start, dt.UTC).isoformat(), "end_date_time": dt.datetime.fromtimestamp(end, dt.UTC).isoformat()}
        out, heard = [], False
        for one in [s.entity_id for s in self.hass.states.async_all("calendar") if s.state != "unavailable"]:
            try:
                got = await self.hass.services.async_call("calendar", "get_events", {"entity_id": one} | when, blocking=True, return_response=True)
            except (HomeAssistantError, ValueError) as err:
                LOG.info("Kalender %s: %s", one, err)
                continue
            heard = True
            for e in ((got or {}).get(one) or {}).get("events") or []:
                if len(str(e.get("start", ""))) > 10:
                    out.append({"title": str(e.get("summary") or ""), "place": str(e.get("location") or ""),
                                "start": dt.datetime.fromisoformat(e["start"]).timestamp(), "end": dt.datetime.fromisoformat(e["end"]).timestamp()})
        return out if heard else None

    async def _online(self, domain):
        """Hängt die Integration an einem Dienst im Internet? Geräte im Haus dürfen ausgeschaltet sein."""
        try:
            return ((await async_get_integration(self.hass, domain)).iot_class or "").startswith("cloud")
        except IntegrationNotFound:
            return False

    async def entries(self):
        """Zustand jeder Integration für den Wächter: wie viele Entitäten sie hat und wie viele davon nichts liefern."""
        entities, flows, out = er.async_get(self.hass), self.hass.config_entries.flow, []
        for entry in self.hass.config_entries.async_entries(include_ignore=False):
            ids = [e.entity_id for e in er.async_entries_for_config_entry(entities, entry.entry_id) if not e.disabled_by]
            states = [s for s in map(self.hass.states.get, ids) if s is not None]
            login = any(f["context"].get("source") == SOURCE_REAUTH and f["context"].get("entry_id") == entry.entry_id for f in flows.async_progress_by_handler(entry.domain))
            out.append({"id": entry.entry_id, "domain": entry.domain, "name": entry.title or entry.domain, "state": entry.state.value, "off": bool(entry.disabled_by), "online": await self._online(entry.domain),
                        "login": login, "total": len(states), "dead": sum(s.state == "unavailable" for s in states)})
        return out

    async def reload(self, entry_id):
        try:
            await self.hass.config_entries.async_reload(entry_id)
        except Exception as err:  # noqa: BLE001 - fremde Integrationen dürfen beliebig scheitern
            LOG.warning("Neustart einer Verbindung: %s", err)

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
