"""Tankpreise im Umkreis über Tankerkönig.

Die Preise stammen von der Markttransparenzstelle für Kraftstoffe, Lizenz CC BY 4.0, https://creativecommons.tankerkoenig.de.
Eine einzige Umkreissuche liefert alle Tankstellen samt Preisen. Tankerkönig bittet um höchstens eine Abfrage alle fünf Minuten.
"""

import asyncio
import logging
import random
import re
import statistics
import time

from .geo import dist
from .providers import ProviderError

LOG = logging.getLogger("ioniq.fuel")
URL = "https://creativecommons.tankerkoenig.de/json/list.php"
KINDS = {"e10": "Super E10", "e5": "Super", "diesel": "Diesel"}
EVERY_S = 600        # dazu ein zufälliger Versatz, damit nicht alle zur selben Zeit fragen
AWAY_M = 15_000      # ab hier zählt der Umkreis ums Handy statt ums Zuhause
STALE_S = 3 * 3600   # ältere Preise zeigt die App nicht mehr
DAYS = 7             # so viele Tage zählen für „sonst“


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
        self.home = last.get("home") or (self.stations if self.near == "home" else [])  # immer ums Zuhause, für alle, die nicht mitfahren
        self.low = store.get("fuel_low", {})  # günstigster Preis zu Hause je Tag und Sorte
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
            changed = bool(self.stations or self.home)
            if changed:
                self.stations, self.home, self.ts, self.error = [], [], 0, None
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
                found = await self._around(at[0], at[1])
                base = self.car.zone_home() if at[2] == "phone" else None
                if base:
                    await asyncio.sleep(1)
                    self.home = await self._around(base["lat"], base["lon"])
                elif at[2] == "home":
                    self.home = found
            except ProviderError as e:
                if self.error != str(e):
                    LOG.warning("Tankpreise: %s", e)
                self.error = str(e)
                if time.time() - self.ts > STALE_S:
                    self.stations, self.home = [], []
                return True
            self.stations, self.ts, self.near, self.error = found, int(time.time()), at[2], None
            self.store.put("fuel", {"stations": found, "ts": self.ts, "near": self.near} | ({"home": self.home} if at[2] == "phone" else {}))
            self._note()
            return True

    async def _around(self, lat, lon):
        return parse(await self.http.json("GET", URL, timeout=20, params={
            "lat": f"{lat:.4f}", "lng": f"{lon:.4f}", "rad": f"{self.store.settings['fuel']['radius_km']:.0f}", "sort": "dist", "type": "all", "apikey": self.store.settings["fuel_key"]}))

    def _note(self):
        """Den günstigsten Preis des Tages merken, damit sich sagen lässt, was sonst üblich ist."""
        day = time.strftime("%Y-%m-%d")
        today = self.low.setdefault(day, {})
        for kind in KINDS:
            best = self.cheapest(kind, home=True)
            if best:
                today[kind] = min(best[kind], today.get(kind, 9))
        self.low = dict(sorted(self.low.items())[-DAYS - 1:])
        self.store.put("fuel_low", self.low)

    def usual(self, kind):
        """Was der günstigste Preis an den letzten Tagen üblicherweise war. None, solange es keine drei Tage gibt."""
        day = time.strftime("%Y-%m-%d")
        seen = [v[kind] for d, v in self.low.items() if d != day and kind in v]
        return round(statistics.median(seen), 3) if len(seen) >= 3 else None

    def cheapest(self, kind, home=False):
        """Günstigste offene Tankstelle für eine Sorte, bei gleichem Preis die nähere."""
        return min((s for s in (self.home if home else self.stations) if s["open"] and s[kind]), key=lambda s: (s[kind], s["km"]), default=None)

    def view(self):
        return {"count": len(self.stations), "open": sum(s["open"] for s in self.stations), "ts": self.ts, "near": self.near, "error": self.error}
