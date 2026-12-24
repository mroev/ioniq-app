"""Bringt das Aussehen der App auf die Dashboards: ein Farbschema und eigene Karten."""

import logging
from pathlib import Path

from homeassistant.components import frontend
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError

from .const import VERSION

LOG = logging.getLogger(__name__)
SOURCE = Path(__file__).parent / "ioniq.yaml"


def _copy(target: Path) -> bool:
    text = SOURCE.read_text(encoding="utf-8")
    if target.exists() and target.read_text(encoding="utf-8") == text:
        return False
    target.parent.mkdir(exist_ok=True)
    target.write_text(text, encoding="utf-8")
    return True


def add_cards(hass: HomeAssistant) -> None:
    """Lädt die Karten auf jeder Seite, sie heißen custom:ioniq-…"""
    frontend.add_extra_js_url(hass, f"/ioniq/static/cards.js?v={VERSION}")


async def add_theme(hass: HomeAssistant) -> None:
    """Legt das Schema „Ioniq“ in den Theme-Ordner. Fehlt der in der Konfiguration, bleibt alles beim Alten."""
    try:
        if await hass.async_add_executor_job(_copy, Path(hass.config.path("themes", "ioniq.yaml"))):
            await hass.services.async_call("frontend", "reload_themes", blocking=True)
    except (OSError, HomeAssistantError) as err:
        LOG.warning("Farbschema nicht angelegt: %s", err)


async def remove_theme(hass: HomeAssistant) -> None:
    await hass.async_add_executor_job(lambda: Path(hass.config.path("themes", "ioniq.yaml")).unlink(missing_ok=True))
    await hass.services.async_call("frontend", "reload_themes", blocking=True)
