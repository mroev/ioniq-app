"""Legt ab, was Home Assistant im Konfigurationsordner erwartet: das Farbschema für die Dashboards und die Sätze für den Sprachassistenten."""

import logging
from pathlib import Path

from homeassistant.components import frontend
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError

from .const import VERSION

LOG = logging.getLogger(__name__)
SOURCE = Path(__file__).parent / "ioniq.yaml"
SENTENCES = Path(__file__).parent / "sentences.yaml"


def _copy(target: Path, source: Path = SOURCE) -> bool:
    text = source.read_text(encoding="utf-8")
    if target.exists() and target.read_text(encoding="utf-8") == text:
        return False
    target.parent.mkdir(parents=True, exist_ok=True)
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


async def add_sentences(hass: HomeAssistant) -> None:
    """Fragen wie „Wo kann ich günstig laden?“ für den eingebauten Assistenten."""
    try:
        if await hass.async_add_executor_job(_copy, _sentences(hass), SENTENCES) and hass.services.has_service("conversation", "reload"):
            await hass.services.async_call("conversation", "reload", blocking=True)
    except (OSError, HomeAssistantError) as err:
        LOG.warning("Sätze für den Assistenten nicht angelegt: %s", err)


def _sentences(hass: HomeAssistant) -> Path:
    return Path(hass.config.path("custom_sentences", "de", "ioniq_app.yaml"))


async def remove_files(hass: HomeAssistant) -> None:
    def clean() -> None:
        for path in (Path(hass.config.path("themes", "ioniq.yaml")), _sentences(hass)):
            path.unlink(missing_ok=True)

    await hass.async_add_executor_job(clean)
    await hass.services.async_call("frontend", "reload_themes", blocking=True)
    if hass.services.has_service("conversation", "reload"):
        await hass.services.async_call("conversation", "reload", blocking=True)
