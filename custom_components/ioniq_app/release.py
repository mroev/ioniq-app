"""Sieht nach, ob es im Repo eine neuere Fassung der App gibt. Installiert wird erst auf Knopfdruck in der App."""

import json
import logging
import time

from homeassistant.loader import async_get_integration

from .const import DOMAIN, VERSION
from .providers import ProviderError

LOG = logging.getLogger(__name__)
EVERY_S = 6 * 3600


def newer(a, b):
    """Ist Fassung a neuer als b?"""
    def parts(v):
        return [int(x) if x.isdigit() else 0 for x in str(v).split(".")[:3]]
    return parts(a) > parts(b)


class Release:
    def __init__(self, hass, http):
        self.hass, self.http = hass, http
        self.latest, self.repo = "", ""
        self._next = time.monotonic() + 60

    @property
    def available(self):
        return self.latest if self.latest and newer(self.latest, VERSION) else ""

    async def tick(self, force=False):
        if not force and time.monotonic() < self._next:
            return False
        self._next = time.monotonic() + EVERY_S
        url = (await async_get_integration(self.hass, DOMAIN)).documentation or ""
        self.repo = url.removeprefix("https://github.com/").strip("/")
        if self.repo.count("/") != 1 or self.repo.startswith("OWNER"):
            return False
        try:
            raw = await self.http.raw("GET", f"https://raw.githubusercontent.com/{self.repo}/main/custom_components/{DOMAIN}/manifest.json", timeout=10, limit=20_000)
            self.latest = str(json.loads(raw)["version"])
        except (ProviderError, ValueError, KeyError, TypeError) as err:
            LOG.info("Update: %s", err)
            self._next = time.monotonic() + 1800
            return False
        return True
