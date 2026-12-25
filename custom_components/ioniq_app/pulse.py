"""Taktgeber für die Autodaten: öfter fragen, wenn sich etwas tut, und das Auto auf Wunsch wecken.

Hyundai gibt nur heraus, was das Auto zuletzt selbst geschickt hat. Beim Fahren und Laden lohnt sich häufiges Fragen, geparkt schläft es
und schickt nichts. Wecken kann es nur Bluelink, und jedes Wecken kostet etwas aus der 12-Volt-Batterie."""

import asyncio
import logging
import time

from .bridge import BridgeError

LOG = logging.getLogger("ioniq.pulse")
BUSY_S = 360       # beim Fahren und Laden
AWAKE_S = 480      # das Auto hat sich in der letzten halben Stunde gemeldet
OPEN_S = 45        # beim Öffnen der App frühestens so lange nach der letzten Abfrage
BRAKE_S = 3600     # Pause, nachdem Hyundai gebremst hat
WAKE_S = 1200      # höchstens alle 20 Minuten wecken
WAKE_MAX = 15      # und so oft am Tag
STALE_MIN = 30     # ab diesem Alter lohnt sich Wecken
WEAK_AUX = 60      # Prozent der 12-Volt-Batterie, darunter bleibt das Auto in Ruhe


class Pulse:
    def __init__(self, store, bridge, car, trip, clock=time.time):
        self.store, self.bridge, self.car, self.trip, self.clock = store, bridge, car, trip, clock
        self.asked, self.brake, self.note = 0.0, 0.0, ""
        self.waking = False
        self._job = self._call = None

    def rhythm(self):
        """Sekunden zwischen zwei Abfragen. None: Der Takt der Integration (15 Minuten) reicht."""
        c = self.car.state or {}
        if self.trip.active or c.get("charging") or c.get("ignition"):
            return BUSY_S
        return AWAKE_S if c.get("ts") and self.clock() - c["ts"] < 1800 else None

    async def tick(self):
        every = self.rhythm()
        if every and self.clock() - self.last() >= every and self.clock() >= self.brake:
            await self.ask()
            return True

    def last(self):
        """Wann zuletzt gefragt wurde, von der App oder von der Integration selbst."""
        return max(self.asked, (self.car.state or {}).get("asked") or 0)

    async def ask(self):
        """Neue Werte holen. Wer dazukommt, wartet auf dieselbe Abfrage."""
        if self._job is None or self._job.done():
            self._job = asyncio.create_task(self._ask())
        await asyncio.shield(self._job)

    async def _ask(self):
        self.asked, self.note = self.clock(), ""
        try:
            await self.bridge.poll()
        except BridgeError as e:
            self.note = str(e)
            LOG.info("Autodaten: %s", e)
        self.car.refresh()
        if "bremst" in self.car.problem:
            self.brake = self.clock() + BRAKE_S

    async def fresh(self, wake=False):
        """Beim Öffnen der App: sofort nachfragen, ein schlafendes Auto wecken, wenn das erlaubt ist."""
        if self.clock() - self.last() >= OPEN_S and self.clock() >= self.brake:
            await self.ask()
        if wake or self.store.settings["car"]["wake"] and self.old() and not self.resting():
            self.wake()

    def old(self):
        age = (self.car.state or {}).get("age_min")
        return age is None or age >= STALE_MIN

    def resting(self):
        """Warum das Auto gerade nicht geweckt wird, sonst leer."""
        now, log = self.clock(), [t for t in self.store.get("wakes", []) if self.clock() - t < 86400]
        aux = (self.car.state or {}).get("aux")
        if not self.bridge.can_wake():
            return "Ohne Bluelink lässt sich das Auto nicht wecken"
        if self.waking:
            return "Das Auto wird gerade geweckt"
        if log and now - log[-1] < WAKE_S:
            return f"Gerade erst geweckt, wieder in {max(1, round((WAKE_S - now + log[-1]) / 60))} min"
        if len(log) >= WAKE_MAX:
            return "Heute schon oft genug geweckt"
        if aux is not None and aux < WEAK_AUX:
            return f"Die 12-Volt-Batterie hat nur {aux:.0f} %, das Auto bleibt in Ruhe"
        return ""

    def wake(self):
        """Das Auto über Bluelink nach seinem Stand fragen. Das dauert bis zu zwei Minuten und läuft nebenbei."""
        self.note = self.resting()
        if self.note:
            return False
        log = [t for t in self.store.get("wakes", []) if self.clock() - t < 86400]
        self.store.put("wakes", [*log, self.clock()][-WAKE_MAX:])
        self.waking = True
        self._call = asyncio.create_task(self._wake())
        return True

    async def _wake(self):
        try:
            await self.bridge.wake()
        except BridgeError as e:
            self.note = f"Das Auto hat sich nicht wecken lassen: {e}"
            LOG.info("Wecken: %s", e)
        finally:
            self.waking = False
            self.car.refresh()

    def view(self):
        c = self.car.state or {}
        return {"asked": round(self.last()) or None, "said": c.get("ts"), "quiet": bool(c.get("ts")) and self.old() and not c.get("charging"), "can_wake": self.bridge.can_wake(), "auto_wake": self.store.settings["car"]["wake"],
                "resting": self.resting(), "waking": self.waking, "note": self.note, "every_min": round((self.rhythm() or 900) / 60)}
