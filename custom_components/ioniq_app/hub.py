"""Hält alles zusammen und läuft im Takt."""

import asyncio
import logging
import time
from datetime import timedelta

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.event import async_call_later, async_track_state_change_event, async_track_time_interval

from .access import Access
from .agenda import Agenda
from .bridge import Bridge
from .car import CarService
from .chargers import Chargers
from .const import SIGNAL
from .desk import Desk
from .fuel import Fuel
from .guard import Guard
from .journal import Journal
from .net import Http
from .opendata import OpenData
from .planner import Planner, PlanError, gmaps
from .providers import Providers
from .pulse import Pulse
from .release import Release
from .store import Store
from .sense import goals
from .training import Training
from .trip import QUIT_ACTION, SOC_ACTION, SWAP_ACTION, TRY_ACTION, Trip
from .watch import Watch

LOG = logging.getLogger(__name__)
SETTLE_S = 1.5  # so lange nach dem ersten neuen Wert wartet die App auf die übrigen
type IoniqEntry = ConfigEntry[Hub]


class Hub:
    def __init__(self, hass: HomeAssistant, store: Store, open_: OpenData, training: Training | None = None) -> None:
        self.hass, self.store, self.open = hass, store, open_
        self.bridge = Bridge(hass)
        self.open.http = Http(async_get_clientsession(hass))
        self.providers = Providers(self.open.http, store, self.open)
        self.car = CarService(store, self.bridge, self.providers)
        self.providers.local = self._home_weather
        self.planner = Planner(store, self.providers, self.car.factor, self.car.start, self.car.doubt)
        self.trip = Trip(store, self.planner, self.providers, self.car, self.bridge)
        self.pulse = Pulse(store, self.bridge, self.car, self.trip)
        self.desk = Desk(store, self.planner, self.car, self.providers)
        self.watch = Watch(store, self.open, self.car, busy=lambda: bool(self.desk.steps))
        self.fuel = Fuel(store, self.providers.http, self.car)
        self.chargers = Chargers(store, self.providers, self.car, self.planner, self.bridge)
        self.journal = Journal(store, self.car, self.bridge, self.providers)
        self.agenda = Agenda(store, self.bridge, self.providers, self.car, self.planner, self.chargers, self.trip)
        self.trip.goals = lambda now: goals(store, self.car, self.agenda, now)
        self.guard = Guard(store, self.bridge, self.trip)
        self.release = Release(hass, self.providers.http)
        self.access = Access(hass, store)
        self.training = training or Training(hass, store)
        self._busy = asyncio.Lock()
        self._watch = self._soon = None
        self._seen = None  # der Stand, zu dem es schon Mitteilungen gab
        self._watched = ()
        self.open_for_work = True  # nach dem Entladen sind die Datenbanken zu

    async def _home_weather(self, times):
        """Wetter zu Hause je Zeit, wenn Open-Meteo nicht antwortet: aus der Vorhersage in Home Assistant, sonst nur das Thermometer."""
        rows, temp = await self.bridge.forecast(), self.car.outside()[0]
        out = []
        for t in times:
            hour = min(rows, key=lambda h: abs(h - t), default=None)
            out.append(rows[hour] if hour is not None and abs(hour - t) <= 5400 else None if temp is None else (temp, 0.0, 0.0, 0.0))
        return out

    @callback
    def start(self, entry):
        entry.async_on_unload(async_track_time_interval(self.hass, self._tick, timedelta(seconds=30)))
        entry.async_on_unload(self._unwatch)
        entry.async_on_unload(self.hass.bus.async_listen("mobile_app_notification_action", self._answered))
        self.access.start(entry)

    @callback
    def _answered(self, event):
        """Knopf in einer Mitteilung."""
        action = event.data.get("action")
        if action == SOC_ACTION:
            self.hass.async_create_task(self._told(event.data.get("reply_text")), "ioniq_app Akkustand")
        elif action == SWAP_ACTION:
            self.hass.async_create_task(self._told(None, swap=True), "ioniq_app Route wechseln")
        elif action == QUIT_ACTION and self.trip.active:
            self.hass.async_create_task(self.trip.leave(), "ioniq_app Fahrt beenden")
        elif action == TRY_ACTION:
            self.hass.async_create_task(self.trip.rehearsed(), "ioniq_app Probe")
        elif self.agenda.answer(action):
            self.side(self.agenda, "Termine")

    async def _told(self, text, swap=False):
        why = "Der Vorschlag gilt nicht mehr"
        try:
            done = await (self.trip.swap(notify=True) if swap else self.trip.answer(SOC_ACTION, text))
        except PlanError as e:
            LOG.info("Antwort aus der Mitteilung: %s", e)
            done, why = False, str(e)
        if done:
            async_dispatcher_send(self.hass, SIGNAL)
        elif swap and self.trip.active:
            await self.trip.push("Nicht gewechselt", f"{why}. Deine Route bleibt, wie sie ist.", tag="offer")

    async def _tick(self, _now=None):
        self.side(self.pulse, "Autodaten")
        self.side(self.watch, "Belegung")
        self.side(self.fuel, "Tankpreise")
        self.side(self.chargers, "Ladesäulen")
        self.side(self.journal, "Fahrtenbuch")
        self.side(self.car.learner, "Verbrauch")
        self.side(self.providers.meteo, "Höhen")
        self.side(self.agenda, "Termine")
        self.side(self.guard, "Verbindungen")
        self.side(self.release, "Update")
        self.side(self.training, "Training")
        if self._busy.locked():
            return
        async with self._busy:
            try:
                self._rewatch()
                _, now = self.car.refresh()
                before, self._seen = self._seen, now  # auch andere Teile lesen das Auto neu, ein Wechsel darf dabei nicht untergehen
                await self._events(before, now)
                await self.trip.tick()
            except Exception:  # noqa: BLE001 - ein Fehler darf den Takt nicht anhalten
                LOG.exception("Aktualisierung fehlgeschlagen")
        async_dispatcher_send(self.hass, SIGNAL)

    def side(self, part, name):
        """Läuft neben dem Takt, damit eine langsame Antwort keine Fahrt aufhält."""
        self.hass.async_create_background_task(self.run(part, name), "ioniq_app " + name)

    async def run(self, part, name, **options):
        if not self.open_for_work:
            return
        try:
            if await part.tick(**options):
                async_dispatcher_send(self.hass, SIGNAL)
        except Exception:  # noqa: BLE001 - ein Teil darf ausfallen, die anderen laufen weiter
            LOG.exception("%s fehlgeschlagen", name)

    async def fuel_tick(self, force=False):
        await self.run(self.fuel, "Tankpreise", force=force)

    @callback
    def _rewatch(self):
        """Bei neuen Werten vom Auto sofort reagieren statt erst im nächsten Takt."""
        ids = {i for c in self.car.cars.values() for k, i in c["ids"].items() if k in ("soc", "charging", "plugged")}
        ids |= {i for p in self.bridge.phones() for k, i in p["auto"].items() if k in ("car_battery", "car_range_remaining", "car_charging_status")}
        ids = tuple(sorted(ids))
        if ids == self._watched:
            return
        self._unwatch()
        self._watched = ids
        if ids:
            self._watch = async_track_state_change_event(self.hass, ids, self._changed)

    @callback
    def _changed(self, _event):
        """Eine Meldung vom Auto schreibt HA Wert für Wert, den Akkustand zuerst und den Kilometerstand später. Wer sofort liest, bekommt den neuen Akku
        mit den alten Kilometern, und im Fahrtenbuch stehen die Prozente dann bei der falschen Fahrt."""
        if not self._soon:
            self._soon = async_call_later(self.hass, SETTLE_S, self._settled)

    @callback
    def _settled(self, _now):
        self._soon = None
        self.hass.async_create_task(self._tick(), "ioniq_app")

    @callback
    def _unwatch(self):
        if self._watch:
            self._watch()
            self._watch = None
        if self._soon:
            self._soon()
            self._soon = None

    async def refresh(self):
        await self._tick()

    async def _events(self, before, now):
        """Mitteilungen außerhalb einer Fahrt."""
        if not now or now["soc"] is None:
            return
        n = self.store.settings["notify"]
        sent = self.store.get("alerts", {})
        old = dict(sent)
        if n["charged"] and before and before.get("charging") and now["charging"] is False and not self.trip.busy:
            limit = now["limit_ac"] or 0
            if now["plugged"] is not False or now["soc"] >= limit - 1:
                rest = self.car.consumption()["range_mixed"]
                await self.trip.push("Ioniq geladen", f"{now['soc']:.0f} %, reicht für rund {rest} km.", tag="charged", channel="Ioniq Laden", icon="mdi:battery-check", path="/ioniq-app")
        low = n["low_soc"]
        if low and now["soc"] <= low and not now["charging"] and not now["plugged"]:
            if not sent.get("low") and not self.trip.busy:
                sent["low"] = int(time.time())
                rest = self.car.consumption()["range_mixed"]
                best = self.chargers.best()
                tip = f" Beste Säule: {best['name']}, {best['ct']:.0f} ct, {best['km']:.0f} km." if best else ""
                await self.trip.push("Akku fast leer", f"Noch {now['soc']:.0f} %, rund {rest} km.{tip}", url=gmaps([], best) if best else None, tag="low", channel="Ioniq Laden", icon="mdi:battery-alert-variant-outline", path="/ioniq-app#laden")
        elif now["soc"] > low + 5 or now["charging"]:
            sent.pop("low", None)
        if sent != old:
            self.store.put("alerts", sent)
