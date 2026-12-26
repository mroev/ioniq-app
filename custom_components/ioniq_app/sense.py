"""Fahrten von selbst erkennen.

Wer nach dem Planen einfach losfährt, wird trotzdem begleitet. Und auch ganz ohne Planung rechnet die App mit: Home Assistant sieht, wo das
Auto ist und wie voll der Akku ist. Passt der Weg zum nächsten Termin, nach Hause oder zu einem Ort, an dem das Auto öfter steht, läuft die
Fahrt still mit. Eine Mitteilung kommt dann nur, wenn sie hilft: Der Akku reicht nicht, oder ein anderer Weg ist klar besser.
"""

import asyncio
import json
import logging

from . import energy
from .geo import bearing, cumulative, dist, project, simplify
from .planner import PlanError
from .providers import ProviderError

LOG = logging.getLogger("ioniq.sense")
SENSE_KMH = 45     # schneller fährt kein Rennrad: So erkennt die App, dass eine geplante Fahrt mit dem Auto begonnen hat
APART_S = 55       # so weit liegen zwei Positionen auseinander, aus denen sie ein Tempo rechnet
SENSE_M = 5000     # so weit muss sie der Planung schon folgen, die ersten Kilometer sind für viele Ziele dieselben
SENSE_BEFORE, SENSE_AFTER = 45 * 60, 3 * 3600  # Losfahren vor und nach der geplanten Abfahrt
SENSE_SURE_M = 25_000  # biegt sie vorher ab, war es wohl eine andere Fahrt
GUESS_M = 9000     # ohne Planung: so weit weg von der Abfahrt, Luftlinie
GUESS_PART = 0.12  # und so viel vom Weg muss geschafft sein, bei weniger sicheren Zielen doppelt so viel
REST_M = 12_000    # kürzer lohnt sich das Mitdenken nicht mehr
WAIT_S = 150       # Pause zwischen zwei Versuchen
FIRST_M = 9000     # so weit weg ist die erste Säule, die ein erkannter Weg vorschlägt
STILL_S = 1500     # so lange ohne Bewegung, dann ist eine geratene Fahrt vorbei
VISITS = 90 * 86400
QUIT_ACTION = "IONIQ_QUIT"


def toward(name):
    """„nach Hause“, „nach Norddeich“, „zum Ziel“."""
    return "nach Hause" if name == "Zuhause" else f"nach {name}" if name else "zum Ziel"


def spot_key(place):
    return f"{place['lat']:.2f},{place['lon']:.2f}"


def goals(store, car, agenda, now):
    """Wohin das Auto gerade unterwegs sein kann, mit Gewicht: {name, lat, lon, weight, why}."""
    out = []

    def add(name, lat, lon, weight, why):
        if lat is None or lon is None:
            return
        known = next((g for g in out if dist((g["lat"], g["lon"]), (lat, lon)) < 700), None)
        if known:
            known["weight"] += weight
        else:
            out.append({"name": name, "lat": lat, "lon": lon, "weight": weight, "why": why})

    row, home = agenda.next(now), car.zone_home()
    if row and row["leave"] - 3600 <= now <= row["start"] + 900:
        add(row["place"], row["lat"], row["lon"], 5.0, f"Termin „{row['title'][:40]}“")
    if home:
        add("Zuhause", home["lat"], home["lon"], 3.0, "Weg nach Hause")
    for p in store.settings["places"]:
        add(p["name"], p["lat"], p["lon"], 0.6, "gemerkter Ort")
    for r in store.rows("SELECT data FROM plans WHERE id LIKE 'voll:%' AND ts > ? ORDER BY ts DESC", (now - 3 * 86400,)):
        to = json.loads(r["data"])["ask"]["to"]
        add(to.get("name") or "Ziel", to["lat"], to["lon"], 1.5, "vor Kurzem geplant")
    stays = []  # wo das Auto öfter ankommt
    for r in store.rows("SELECT lat1, lon1, name1 FROM journeys WHERE end > ? AND lat1 IS NOT NULL ORDER BY end DESC LIMIT 400", (now - VISITS,)):
        spot = next((s for s in stays if dist((s["lat"], s["lon"]), (r["lat1"], r["lon1"])) < 400), None)
        if spot:
            spot["n"] += 1
        else:
            stays.append({"lat": r["lat1"], "lon": r["lon1"], "name": r["name1"], "n": 1})
    for s in stays:
        if s["n"] >= 2:
            add(s["name"] if s["name"] not in (None, "", "Unterwegs", "Unbekannt") else "deinem Ziel", s["lat"], s["lon"], min(3.0, 0.7 * s["n"]), "da stehst du öfter")
    return sorted((g for g in out if g["weight"] >= 1.2), key=lambda g: -g["weight"])


class Sense:
    """Teil der Fahrt (Trip) und arbeitet mit deren Zustand."""

    goals = staticmethod(lambda now: [])  # der Hub setzt hier goals() ein
    _seen = None         # letzte Position, solange keine Fahrt läuft
    _trail = ()          # Spur seit der Abfahrt: (Zeit, lat, lon, Genauigkeit, Quelle). Die erste Stelle ist dort, wo das Auto stand
    _still = None        # seit wann sich nichts bewegt
    _ways = None         # übliche Wege zu möglichen Zielen, einmal je Fahrt geholt
    _again = 0.0

    def _whereabouts(self):
        """Neueste Position von Handy oder Auto: (Zeit, lat, lon, Genauigkeit, Quelle)."""
        best, phone, c = None, self.car.phone(), self.car.state or {}
        got = self.car.tracker(phone["tracker"]) if phone and phone["tracker"] else None
        if got:
            best = (got[2], got[0], got[1], got[3], "Handy")
        if c.get("lat") is not None and c.get("pos_ts") and (best is None or c["pos_ts"] > best[0]):
            best = (c["pos_ts"], c["lat"], c["lon"], 30, "Auto")
        return best

    async def _sense(self):
        """Bewegt sich das Handy oder das Auto zügig, gehört das vielleicht zu einer Fahrt, die zu begleiten sich lohnt."""
        now, spot, wanted = self.clock(), self._whereabouts(), self.store.settings["notify"]
        if not spot or not (wanted["sense"] or wanted["guess"]):
            return
        self._follow(spot)
        if now - spot[0] > 300:
            return
        before = self._seen
        if before and before[4] == spot[4] and spot[0] - before[0] < APART_S:
            return  # mit Google Maps meldet sich das Handy alle 30 Sekunden, das ist für ein Tempo zu dicht. Verglichen wird weiter mit der alten Stelle
        self._seen = spot
        if not before or before[4] != spot[4]:
            return
        gone, took = dist(before[1:3], spot[1:3]), spot[0] - before[0]
        if took > 900 or gone < 750 or gone / took * 3.6 < SENSE_KMH:
            return
        if not (wanted["sense"] and await self._planned(before, spot, gone)) and wanted["guess"] and not self.t:
            await self._guess()

    async def _planned(self, before, spot, gone):
        """Folgt die Bewegung einer Planung der letzten Stunden, beginnt die Fahrt."""
        now, used, opened, no = self.clock(), self.store.get("sensed", []), self.store.get("picked", ""), self.store.get("not_there", {})
        # Zuerst der Vorschlag, den der Fahrer in Google Maps geöffnet hat, sonst die Empfehlung der neuesten Planung
        for row in self.store.rows("SELECT id, ts, data FROM plans WHERE id NOT LIKE 'voll:%' ORDER BY id = ? DESC, ts DESC, rowid", (opened,)):
            plan = json.loads(row["data"])
            sure = plan["id"] == opened
            if plan["id"] in used or not -SENSE_BEFORE < now - plan["ts"] < SENSE_AFTER * (2 if sure else 1) or row["ts"] < no.get(spot_key(plan["to"]), 0):
                continue
            tr = plan["_track"]
            (s0, off0, _), (s1, off1, _) = (project(p[1:3], tr["pts"], tr["cum"]) for p in (before, spot))
            if off0 > 250 or off1 > 250 or not 700 < s1 - s0 < 1.6 * gone + 500 or not (SENSE_M / 2 if sure else SENSE_M) < s1 < 0.6 * tr["cum"][-1]:
                continue
            await self.start(plan)
            self.t["auto"] = True
            c = self.car.state or {}
            if c.get("soc") is not None and c.get("soc_ts") and now - c["soc_ts"] < 2400:  # der echte Stand zählt, nicht der von der Planung
                self.t["soc"] = {"v": c["soc"], "ts": c["soc_ts"], "m": 0.0, "src": "Auto"}
                self.t["anchor"] = None
            await self.push(f"Fahrt {toward(plan['to'].get('name'))}", f"Ich habe erkannt, dass du unterwegs bist, und melde mich bei Stau, knappem Akku oder einer besseren Route. {self._describe(plan)}", tag="sense", url=plan["gmaps"], actions=[(QUIT_ACTION, "Nicht begleiten")])
            return True
        return False

    # ---------- Ohne Planung ----------

    def _follow(self, spot):
        """Die Spur weiterschreiben. Nach einer Pause beginnt sie dort neu, wo das Auto stand."""
        trail = self._trail
        if trail and spot[0] <= trail[-1][0]:
            return
        if not trail:
            self._trail = (spot,)
        elif dist(trail[-1][1:3], spot[1:3]) < 150:  # steht
            self._still = self._still or trail[-1][0]
            self._trail = (spot,) if spot[0] - self._still > 480 else (*trail[:-1], (spot[0], *trail[-1][1:]))
            if len(self._trail) == 1:
                self._ways = None
        else:
            self._still = None
            if spot[0] - trail[-1][0] > 600:  # so lange still, das war eine Pause
                trail, self._ways = trail[-1:], None
            self._trail = (*trail, spot) if len(trail) < 80 else (trail[0], *trail[2:], spot)

    def _in_car(self):
        """Ist das wirklich der Ioniq? Im Zug oder als Beifahrer fährt das Handy ohne ihn."""
        c, (first, *rest), linked = self.car.state or {}, self._trail, self.car.linked()
        if c.get("lat") is None or not c.get("pos_ts"):
            return linked
        here = c["lat"], c["lon"]
        if rest and c["pos_ts"] > rest[0][0] + 240:  # es hat sich seit der Abfahrt gemeldet: War es auf derselben Strecke?
            return dist(here, first[1:3]) > 1500 and min(dist(here, p[1:3]) for p in rest) < 4000
        return dist(here, first[1:3]) < (1500 if linked else 600)  # Android Auto gibt es auch in anderen Autos

    def _level(self):
        """Akkustand jetzt. Ist die letzte Meldung von vor der Abfahrt, kommt der gefahrene Weg überschlagen dazu."""
        c, trail = self.car.state or {}, self._trail
        if c.get("soc") is None or not c.get("soc_ts"):
            return None
        since = [p for p in trail if p[0] >= c["soc_ts"]]
        metres = sum(dist(a[1:3], b[1:3]) for a, b in zip(since, since[1:])) * 1.12 + (0 if not since or since[0] is trail[0] else 1500)
        off = self.planner.start() * energy.start_kwh(10.0 if c.get("temp") is None else c["temp"]) if metres else 0.0
        return max(1.0, c["soc"] - (metres / 1000 * 0.18 * self.planner.factor() + off) / self.planner.vehicle().cap * 100)

    async def _leads(self, goal, trail):
        """Welcher Teil des Wegs dorthin geschafft ist. None: Die Spur liegt auf keinem üblichen Weg."""
        start, end = trail[0][1:3], (goal["lat"], goal["lon"])
        key = tuple(round(x, 3) for x in (*start, *end))
        self._ways = self._ways or {}
        if key not in self._ways:
            try:
                routes = await self.providers.routes([start, end], self.store.settings["plan"]["cruise_kmh"], more=2)
            except ProviderError:
                return None
            self._ways[key] = await asyncio.to_thread(lambda: [(line, cumulative(line)) for line in (simplify(r.points, 40) for r in routes)])
        marks = trail[1:][::-1][::max(1, len(trail) // 20)][::-1]  # ein paar Stellen genügen, die letzte gehört immer dazu

        def match():
            best = None
            for line, cum in self._ways[key]:
                hits = [(*project(p[1:3], line, cum)[:2], min(900, max(350, p[3] + 200))) for p in marks]
                near = [s for s, off, wide in hits if off < wide]
                if len(near) >= 0.8 * len(hits) and hits[-1][1] < hits[-1][2] and near[-1] >= max(near) - 1500:
                    best = max(best or 0.0, near[-1] / cum[-1])
            return best

        return await asyncio.to_thread(match)

    async def _guess(self):
        """Ohne Planung unterwegs: Führt der Weg zu einem Ziel, das infrage kommt?"""
        now, trail = self.clock(), self._trail
        if now < self._again or len(trail) < 3 or dist(trail[0][1:3], trail[-1][1:3]) < GUESS_M or not self._in_car():
            return
        level = self._level()
        if level is None:
            return
        self._again = now + WAIT_S
        here, found, no = trail[-1][1:3], [], self.store.get("not_there", {})
        for goal in self.goals(now):
            spot = goal["lat"], goal["lon"]
            first, left = dist(trail[0][1:3], spot), dist(here, spot)
            if left < REST_M or first - left < 0.5 * dist(trail[0][1:3], here) or now - no.get(spot_key(goal), 0) < 12 * 3600:
                continue
            part = await self._leads(goal, trail)
            if part is not None:
                found.append((goal, part))
            if len(found) == 3:
                break
        if not found or self.t:
            return
        sure = lambda g: GUESS_PART if g["weight"] >= 3 else 2 * GUESS_PART
        goal, part = found[0]
        rivals = [(g, x) for g, x in found[1:] if g["weight"] > 0.7 * goal["weight"] and dist((g["lat"], g["lon"]), (goal["lat"], goal["lon"])) > 15_000]
        open_ = bool(rivals) and part < 0.4  # noch führen mehrere wahrscheinliche Ziele hier entlang
        if open_:
            goal, part = min([(goal, part), *rivals], key=lambda x: dist(here, (x[0]["lat"], x[0]["lon"])))
        if part < sure(goal):
            return
        way = round(bearing(trail[-2][1:3], here)) if 60 < dist(trail[-2][1:3], here) < 6000 else None
        dest, plan = {k: goal[k] for k in ("lat", "lon", "name")}, None
        for lead in (FIRST_M, 0):  # zur ersten Säule muss Zeit bleiben, wenn es irgendwie geht
            try:
                plan = plan or await self.planner.plan({"lat": here[0], "lon": here[1], "name": "Aktuelle Position"}, dest, level, now=now, heading=way, lead=lead, cold=0.0)
            except PlanError as e:
                LOG.info("Mitdenken: %s", e)
        if self.t or not plan or open_ and not plan["stops"]:  # reicht es nicht einmal bis zum nächsten der möglichen Ziele, hilft die Nachricht auf jeden Fall
            return
        await self.start(plan, why=goal["why"])
        LOG.info("Fahrt %s erkannt (%s)", toward(goal["name"]), goal["why"])
        if plan["stops"]:
            await self._short(f"Mit {level:.0f} % kämst du " + (f"mit rund {plan['direct_soc']:.0f} % an" if plan["direct_soc"] >= 1 else "nicht an"))

    async def _short(self, reason):
        """Der Akku reicht auf einer erkannten Fahrt nicht. Ab hier begleitet die App sie richtig."""
        plan = self.t["plan"]
        await self.join()
        if self.store.settings["notify"]["reroute"]:
            await self.push(f"Akku reicht nicht bis {'nach Hause' if plan['to'].get('name') == 'Zuhause' else plan['to'].get('name') or 'zum Ziel'}", f"{reason}. {self._describe(plan)}", url=self.link(), tag="route", actions=[(QUIT_ACTION, "Nicht begleiten")])

    async def join(self):
        """Aus dem stillen Mitdenken wird eine richtige Begleitung."""
        if self.t and self.t.pop("quiet", None):
            await self._precise(True)

    async def leave(self, text="Nicht begleitet"):
        """Der Fahrer will hier keine Begleitung oder das Ziel stimmt nicht. Für heute ist dort Ruhe, bis er neu plant."""
        if self.t:
            self.store.put("not_there", {k: v for k, v in self.store.get("not_there", {}).items() if self.clock() - v < 86400} | {spot_key(self.t["dest"]): self.clock()})
            await self.stop(text)
