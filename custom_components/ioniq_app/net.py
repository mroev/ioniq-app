"""Anfragen ans Netz: höflich, mit Zeitgrenze und mit Meldungen, die der Nutzer lesen darf."""

import asyncio
import json
import logging
import time

import aiohttp

from .const import VERSION

LOG = logging.getLogger("ioniq.net")
TOMTOM = "https://api.tomtom.com"


class ProviderError(Exception):
    """Meldung, die der Nutzer lesen darf."""


class Http:
    """Anfragen mit Kennung, Zeitgrenze und höchstens einer Anfrage je Sekunde und Dienst."""

    def __init__(self, session):
        self.session = session
        self.headers = {"User-Agent": f"IoniqApp/{VERSION} (Home Assistant, privat)"}
        self._last = {}
        self._locks = {}

    async def json(self, method, url, **kw):
        try:
            return json.loads(await self.raw(method, url, **kw))
        except ValueError:
            raise ProviderError(f"{url.split('/')[2]} liefert keine lesbare Antwort") from None

    async def follow(self, url):
        """Ziel einer Weiterleitung, ohne ihr zu folgen."""
        try:
            async with self.session.get(url, headers=self.headers, timeout=aiohttp.ClientTimeout(total=8), allow_redirects=False) as r:
                return r.headers.get("Location")
        except (aiohttp.ClientError, asyncio.TimeoutError, OSError) as e:
            raise ProviderError(f"{url.split('/')[2]} ist nicht erreichbar ({type(e).__name__})") from None

    async def raw(self, method, url, *, timeout=20, polite=0.0, limit=30_000_000, again=True, **kw):
        host = url.split("/")[2]
        if url.startswith(TOMTOM):  # kostenlos sind fünf Anfragen je Sekunde
            polite = 0.25
        if polite:
            lock = self._locks.setdefault(host, asyncio.Lock())
            async with lock:
                wait = self._last.get(host, 0) + polite - time.monotonic()
                if wait > 0:
                    await asyncio.sleep(wait)
                self._last[host] = time.monotonic()
        try:
            async with self.session.request(method, url, headers=self.headers, timeout=aiohttp.ClientTimeout(total=timeout), **kw) as r:
                if r.status == 429 and again:  # zu viele Anfragen je Sekunde: kurz warten, dann ein zweiter Versuch
                    await asyncio.sleep(1.2)
                    return await self.raw(method, url, timeout=timeout, polite=polite, limit=limit, again=False, **kw)
                if r.status != 200:
                    raise ProviderError(f"{host} antwortet mit Status {r.status}")
                # content.read(n) liefert nur, was schon da ist. Große Antworten kommen in Stücken
                raw = bytearray()
                async for chunk in r.content.iter_chunked(65536):
                    raw += chunk
                    if len(raw) > limit:
                        raise ProviderError(f"{host} schickt zu viele Daten")
                return bytes(raw)
        except (aiohttp.ClientError, asyncio.TimeoutError, OSError) as e:
            raise ProviderError(f"{host} ist nicht erreichbar ({type(e).__name__})") from None


def read(parse, data, *rest):
    """Fremde Antwort auswerten. Passt sie nicht zum erwarteten Aufbau, gilt der Dienst als ausgefallen."""
    try:
        return parse(data, *rest)
    except (KeyError, IndexError, TypeError, ValueError, AttributeError, ZeroDivisionError) as e:
        LOG.info("%s: %s %s", getattr(parse, "__name__", "Antwort"), type(e).__name__, e)
        raise ProviderError("Der Dienst liefert keine lesbare Antwort") from None
