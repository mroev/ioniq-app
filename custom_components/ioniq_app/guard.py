"""Wächter: erkennt Verbindungen, die nichts mehr liefern, startet sie neu und meldet sich erst, wenn das nicht hilft."""

import datetime as dt
import logging
import time

from .car import TZ

LOG = logging.getLogger("ioniq.guard")
EVERY_S = 300
WARMUP_S = 900                                  # nach dem Start von Home Assistant erst einmal ankommen lassen
RETRY_S = (30 * 60, 2 * 3600, 6 * 3600, 24 * 3600)  # so lange gestört, dann neu starten
TELL_S = 3 * 3600                               # und so lange, dann Bescheid sagen
SILENT = 0.8                                    # so ein Anteil ohne Werte gilt als Ausfall, einzelne Statusanzeigen bleiben oft stehen
SKIP = ("ioniq_app", "marketplace")


class Guard:
    def __init__(self, store, bridge, trip, clock=time.time):
        self.store, self.bridge, self.trip, self.clock = store, bridge, trip, clock
        self.bad = {}      # Eintrag: {name, domain, why, since, tries, told}
        self.fine = 0
        self._next, self._born = 0.0, clock()

    @property
    def s(self):
        return self.store.settings["guard"]

    async def tick(self, force=False):
        """Rückgabe: ob sich etwas geändert hat."""
        now = self.clock()
        if not self.s["on"]:
            changed, self.bad = bool(self.bad), {}
            return changed
        if not force and (now < self._next or now - self._born < WARMUP_S):
            return False
        self._next = now + EVERY_S
        before = {k: (v["why"], v["tries"]) for k, v in self.bad.items()}
        for action, one in self.judge(await self.bridge.entries(), now, quiet=not 7 <= dt.datetime.fromtimestamp(now, TZ).hour < 22):
            if action == "reload":
                self.store.log("guard", f"{one['name']} liefert nichts, Neustart {one['tries']}")
                await self.bridge.reload(one["id"])
            elif self.s["notify"]:
                text = "Bitte in Home Assistant neu anmelden." if one["why"] == "login" else f"Seit {self.age(one, now)} kommt nichts mehr. {one['tries']}-mal neu gestartet, ohne Erfolg."
                await self.trip.push(f"{one['name']}: {'Anmeldung abgelaufen' if one['why'] == 'login' else 'keine Daten'}", text,
                                     path=f"/config/integrations/integration/{one['domain']}", tag="guard-" + one["domain"], channel="Verbindungen", icon="mdi:lan-disconnect")
        return before != {k: (v["why"], v["tries"]) for k, v in self.bad.items()}

    def judge(self, entries, now, quiet=False):
        """Was zu tun ist. Gestört heißt: lief schon einmal, und jetzt sind alle Werte weg oder die Anmeldung ist abgelaufen.

        Das zählt nur für Dienste aus dem Internet. Ein ausgeschalteter Fernseher ist kein Fehler. quiet: nachts keine Mitteilung."""
        seen, todo, fine = self.store.get("guard_seen", {}), [], 0
        known = dict(seen)
        for e in entries:
            if e["domain"] in SKIP or e["off"]:
                self.bad.pop(e["id"], None)
                continue
            if e["state"] in ("setup_in_progress", "unload_in_progress", "not_loaded"):  # startet gerade neu
                continue
            why = "login" if e["login"] else "" if not e["online"] else "error" if e["state"] in ("setup_error", "setup_retry", "migration_error", "failed_unload") else "silent" if e["state"] == "loaded" and e["dead"] and e["dead"] >= SILENT * e["total"] else ""
            if not why:
                if e["state"] == "loaded":
                    known[e["id"]] = int(now)
                    fine += 1
                if self.bad.pop(e["id"], None):
                    self.store.log("guard", f"{e['name']} läuft wieder")
                continue
            if e["id"] not in known and why != "login":  # war hier noch nie in Ordnung, etwa noch nicht fertig eingerichtet
                continue
            one = self.bad.setdefault(e["id"], {"id": e["id"], "name": e["name"], "domain": e["domain"], "since": now, "tries": 0, "told": False})
            one["why"] = why
            down = now - one["since"]
            if why != "login" and one["tries"] < len(RETRY_S) and down >= RETRY_S[one["tries"]]:
                one["tries"] += 1
                if e["state"] != "setup_retry":  # das versucht Home Assistant schon von selbst
                    todo.append(("reload", one))
            if not one["told"] and not quiet and (why == "login" or down >= TELL_S and one["tries"]):
                one["told"] = True
                todo.append(("tell", one))
        ids = {e["id"] for e in entries}
        self.bad = {k: v for k, v in self.bad.items() if k in ids}
        known = {k: v for k, v in known.items() if k in ids}
        if set(known) != set(seen):
            self.store.put("guard_seen", known)
        self.fine = fine
        return todo

    @staticmethod
    def age(one, now):
        m = (now - one["since"]) / 60
        return f"{m:.0f} Minuten" if m < 90 else f"{m / 60:.0f} Stunden" if m < 2880 else f"{m / 1440:.0f} Tagen"

    def view(self):
        now, text = self.clock(), {"login": "Anmeldung abgelaufen", "error": "startet nicht", "silent": "liefert nichts"}
        return {"on": self.s["on"], "fine": self.fine, "bad": [{"name": b["name"], "domain": b["domain"], "why": text[b["why"]], "since": int(b["since"]), "age": self.age(b, now), "tries": b["tries"]} for b in self.bad.values()]}
