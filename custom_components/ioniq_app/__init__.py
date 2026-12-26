"""Ioniq App: Status, Ladeprotokoll, Leasing-Kilometer und Ladeplaner für den Hyundai Ioniq 3."""

from pathlib import Path

from homeassistant.components import frontend
from homeassistant.components.http import StaticPathConfig
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant

from .api import ApiView, PageView, TrainingPageView
from .const import DOMAIN, VERSION
from .design import add_cards, add_sentences, add_theme, remove_files
from .hub import Hub, IoniqEntry
from .opendata import COUNTRIES, OpenData
from .providers import brand
from .store import Store
from .training import Training

PLATFORMS = [Platform.BINARY_SENSOR, Platform.SENSOR]
WEB = Path(__file__).parent / "web"


async def async_setup_entry(hass: HomeAssistant, entry: IoniqEntry) -> bool:
    store = await hass.async_add_executor_job(Store, hass.config.path(DOMAIN, "app.db"))
    training = await hass.async_add_executor_job(Training, hass, store, hass.config.cache_path(DOMAIN, "training.db"), hass.config.path(DOMAIN))
    hub = entry.runtime_data = Hub(hass, store, await hass.async_add_executor_job(_chargers, hass.config.cache_path(DOMAIN, "ladesaeulen.db")), training)
    if DOMAIN not in hass.data:  # Adressen lassen sich nur einmal je Start anmelden
        hass.data[DOMAIN] = True
        await hass.http.async_register_static_paths([StaticPathConfig("/ioniq/static", str(WEB), True)])
        files = await hass.async_add_executor_job(_pages)
        hass.http.register_view(PageView(files))
        hass.http.register_view(TrainingPageView(await hass.async_add_executor_job((WEB / "training.html").read_bytes)))
        hass.http.register_view(ApiView())
        add_cards(hass)
    frontend.async_register_built_in_panel(
        hass, "iframe", sidebar_title="Ioniq", sidebar_icon="mdi:car-electric", frontend_url_path="ioniq-app",
        config={"url": f"/ioniq/?v={VERSION}"}, require_admin=hub.access.active, update=True)
    frontend.async_register_built_in_panel(
        hass, "iframe", sidebar_title="Training", sidebar_icon="mdi:run-fast", frontend_url_path="ioniq-training",
        config={"url": f"/training?v={VERSION}"}, require_admin=True, update=True)
    await add_theme(hass)
    await add_sentences(hass)
    await hub.refresh()
    hub.start(entry)
    await hub.access.apply()
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True


def _chargers(path):
    """Die Säulendaten lassen sich jederzeit neu laden, deshalb liegen sie im Zwischenspeicher und nicht im Backup."""
    COUNTRIES.load()
    return OpenData(None, path, brand)


def _pages():
    return {name: (WEB / name).read_bytes() for name in ("index.html", "sw.js", "manifest.webmanifest")}


async def async_unload_entry(hass: HomeAssistant, entry: IoniqEntry) -> bool:
    ok = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    if ok:
        entry.runtime_data.open_for_work = False
        frontend.async_remove_panel(hass, "ioniq-app")
        frontend.async_remove_panel(hass, "ioniq-training")
        entry.runtime_data.trip.save()
        await hass.async_add_executor_job(entry.runtime_data.store.close)
        await hass.async_add_executor_job(entry.runtime_data.open.close)
        await hass.async_add_executor_job(entry.runtime_data.training.close)
    return ok


async def async_remove_entry(hass: HomeAssistant, entry: IoniqEntry) -> None:
    await remove_files(hass)
