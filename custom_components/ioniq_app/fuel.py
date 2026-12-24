"""Tankpreise im Umkreis über Tankerkönig.

Die Preise stammen von der Markttransparenzstelle für Kraftstoffe, Lizenz CC BY 4.0, https://creativecommons.tankerkoenig.de.
Eine einzige Umkreissuche liefert alle Tankstellen samt Preisen. Tankerkönig bittet um höchstens eine Abfrage alle fünf Minuten.
"""

import asyncio
import logging
import random
import re
import time

from .geo import dist
from .providers import ProviderError

LOG = logging.getLogger("ioniq.fuel")
URL = "https://creativecommons.tankerkoenig.de/json/list.php"
KINDS = {"e10": "Super E10", "e5": "Super", "diesel": "Diesel"}
EVERY_S = 600        # dazu ein zufälliger Versatz, damit nicht alle zur selben Zeit fragen
AWAY_M = 15_000      # ab hier zählt der Umkreis ums Handy statt ums Zuhause
STALE_S = 3 * 3600   # ältere Preise zeigt die App nicht mehr


def nice(text):
    """Die Meldestelle liefert vieles in Großbuchstaben: ALTE LANDSTRASSE wird Alte Landstrasse."""
    text = " ".join(str(text or "").split())
    if len(text) > 3 and text.isupper():
        text = re.sub(r"[^\W\d_]+", lambda m: m.group().capitalize(), text)
    return re.sub(r"(?i)(?<=[a-zäöüß])str\.?$", "straße", re.sub(r"\bStr\.?$", "Straße", text))


def price(value):
    return round(float(value), 3) if isinstance(value, (int, float)) and not isinstance(value, bool) and 0.3 < value < 9 else None


def parse(data):
    if not isinstance(data, dict) or not data.get("ok"):
        text = str((data or {}).get("message") or "keine Antwort") if isinstance(data, dict) else "keine Antwort"
        raise ProviderError("Der Schlüssel ist ungültig oder noch nicht freigeschaltet" if re.search(r"(?i)key", text) else f"Tankerkönig meldet: {text[:80]}")
    out = []
    for s in data.get("stations") or []:
        try:
            lat, lon = round(float(s["lat"]), 5), round(float(s["lng"]), 5)
        except (KeyError, TypeError, ValueError):
            continue
        street = " ".join(x for x in (nice(s.get("street")), str(s.get("houseNumber") or "").strip()) if x)
        out.append({"id": str(s.get("id", "")), "name": nice(s.get("brand")) or nice(s.get("name")) or "Tankstelle", "street": street, "place": nice(s.get("place")),
                    "lat": lat, "lon": lon, "km": round(float(s.get("dist") or 0), 1), "open": bool(s.get("isOpen")), **{k: price(s.get(k)) for k in KINDS}})
    return sorted(out, key=lambda s: s["km"])


class Fuel:
    def __init__(self, store, http, car):
        self.store, self.http, self.car = store, http, car
        self.error = None
        last = store.get("fuel") or {}
        self.stations, self.ts, self.near = last.get("stations", []), last.get("ts", 0), last.get("near", "home")
        self._next = time.monotonic() + max(0, EVERY_S - max(0, time.time() - self.ts))  # nach einem Neustart nicht gleich wieder fragen
        self._lock = asyncio.Lock()

    @property
    def active(self):
        return bool(self.store.settings["fuel_key"])

    def centre(self):
        """Mittelpunkt: das Zuhause, unterwegs das Handy."""
        home = self.car.zone_home()
        phone = self.car.phone() if self.store.settings["fuel"]["follow"] else None
        got = self.car.tracker(phone["tracker"]) if phone and phone["tracker"] else None
        if got and got[3] <= 2000 and (home is None or dist((got[0], got[1]), (home["lat"], home["lon"])) > AWAY_M):
            return got[0], got[1], "phone"
        return (home["lat"], home["lon"], "home") if home else None

    async def tick(self, force=False):
        """Fragt höchstens alle zehn Minuten. Rückgabe: ob sich etwas geändert hat."""
        if not self.active:
            changed = bool(self.stations)
            if changed:
                self.stations, self.ts, self.error = [], 0, None
                self.store.drop("fuel")
            return changed
        if self._lock.locked() or (not force and time.monotonic() < self._next):
            return False
        async with self._lock:
            self._next = time.monotonic() + EVERY_S + random.uniform(0, 60)
            at = self.centre()
            if not at:
                self.error = "In Home Assistant fehlt der Wohnort"
                return True
            try:
                found = parse(await self.http.json("GET", URL, timeout=20, params={
                    "lat": f"{at[0]:.4f}", "lng": f"{at[1]:.4f}", "rad": f"{self.store.settings['fuel']['radius_km']:.0f}", "sort": "dist", "type": "all",
                    "apikey": self.store.settings["fuel_key"]}))
            except ProviderError as e:
                if self.error != str(e):
                    LOG.warning("Tankpreise: %s", e)
                self.error = str(e)
                if time.time() - self.ts > STALE_S:
                    self.stations = []
                return True
            self.stations, self.ts, self.near, self.error = found, int(time.time()), at[2], None
            self.store.put("fuel", {"stations": found, "ts": self.ts, "near": self.near})
            return True

    def cheapest(self, kind):
        """Günstigste offene Tankstelle für eine Sorte, bei gleichem Preis die nähere."""
        return min((s for s in self.stations if s["open"] and s[kind]), key=lambda s: (s[kind], s["km"]), default=None)

    def view(self):
        return {"count": len(self.stations), "open": sum(s["open"] for s in self.stations), "ts": self.ts, "near": self.near, "error": self.error}
