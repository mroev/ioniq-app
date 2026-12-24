"""Termine mit Ort aus dem Kalender: wann losfahren, reicht der Akku, muss vorher geladen werden."""

import asyncio
import datetime as dt
import logging
import math
import re
import time
import unicodedata

from .car import TZ
from .geo import dist
from .planner import PlanError, gmaps, profile
from .providers import ProviderError

LOG = logging.getLogger("ioniq.agenda")
AHEAD_S = 48 * 3600
EVERY_S = 600        # so oft Kalender und Strecken
LIVE_S = 420         # und so oft, wenn die Abfahrt näher rückt
CLOSE_S = 5400       # ab anderthalb Stunden vorher zählt der Verkehr von jetzt
SOON_S = 3 * 3600    # so kurz vorher beginnt die Fahrt dort, wo ich gerade bin
NIGHT_S = 15 * 3600  # und nachts auswärts gilt das bis zum nächsten Mittag
SKIP_ACTION = "IONIQ_NOT_BY_CAR"
BREAK_S = 4 * 3600   # so lange Pausen zwischen zwei Terminen führen über zu Hause
NEAR_M = 1200        # dahin geht man zu Fuß
FAR_M = 900_000
ROUGH_KW = 45        # mittlere Ladeleistung samt Ankommen und Warten, solange die Säule noch nicht feststeht
LATE_S = 900         # so lange nach der Abfahrtszeit hilft eine Erinnerung noch
NO_PLACE = re.compile(r"https?:|www\.|\b(teams|zoom|meet|webex|skype|online|telefon|telefonisch|telefonat|remote|homeoffice|home office|discord)\b", re.I)
NOT_BY_CAR = re.compile(r"\b(rad|rennrad|\w*radtour|radfahren|fahrrad|laufen|lauf|joggen|zug|bahn|ice|flug|bus|zu fuß)\b", re.I)
HOME = {"zuhause", "zu hause", "daheim", "home", "hause", "nach hause"}


def local(ts):
    return dt.datetime.fromtimestamp(ts, TZ)


def clock_text(ts):
    return local(ts).strftime("%H:%M")


def span(minutes):
    return f"{minutes} min" if minutes < 60 else f"{minutes // 60} h {minutes % 60:02d}"


def words(text):
    """Wörter ab vier Buchstaben, Akzente und „Str.“ gegen „Straße“ zählen nicht als Unterschied."""
    plain = "".join(c for c in unicodedata.normalize("NFKD", text.casefold()) if not unicodedata.combining(c))
    return [re.sub(r"(?<=\w)strasse$", "str", w) for w in re.findall(r"[^\W\d_]{4,}", plain) if w not in ("deutschland", "germany", "nederland", "netherlands")]


def same_town(text, hit):
    return bool(hit.get("town")) and hit["name"].split(",")[0].casefold() == text.strip().casefold()


def nearest(hits, near):
    """Bei gleichnamigen Orten der nähere, Norddeich gibt es auch in Dithmarschen."""
    return min(hits, key=lambda h: dist(near, (h["lat"], h["lon"])) if near else 0, default=None)


def fits(text, hit):
    """Ist der Treffer der Ortssuche wirklich gemeint? Zu „Küche“ findet sie auch ein Küchenstudio."""
    found = f"{hit['name']}, {hit['sub']}"
    code, there = re.search(r"\b\d{5}\b", text), re.findall(r"\b\d{5}\b", found)
    if code and there:
        return code[0] in there
    want, got = words(text), set(words(found))
    if len(text.split()) == 1 and "," not in text:
        return same_town(text, hit)
    hits = sum(w in got for w in want)
    if not re.search(r"\d|,", text):
        return bool(want) and hits == len(want)
    return bool(hits) and (2 * hits > len(want) or 2 * hits == len(want) and want[-1] in got)  # Adresse, der Ort steht meist hinten


class Agenda:
    def __init__(self, store, bridge, providers, car, planner, chargers, trip, clock=time.time):
        self.store, self.bridge, self.providers, self.car = store, bridge, providers, car
        self.planner, self.chargers, self.trip, self.clock = planner, chargers, trip, clock
        self.rows, self.skipped, self.charge, self.ts, self.error = [], [], None, 0, ""
        self._next, self._legs, self._trail, self._soc, self._plan = 0.0, {}, [], None, (None, None)
        self._lock = asyncio.Lock()

    @property
    def s(self):
        return self.store.settings["agenda"]

    def next(self, now=None):
        """Die nächste Fahrt, solange der Termin noch nicht begonnen hat."""
        now = now or self.clock()
        return next((r for r in self.rows if r["start"] > now), None)

    async def tick(self, force=False):
        """Rückgabe: ob sich etwas geändert hat."""
        now = self.clock()
        if not self.s["on"]:
            changed, self.rows, self.skipped, self.charge = bool(self.rows or self.charge), [], [], None
            return changed
        if self._lock.locked():
            return False
        async with self._lock:
            soc = (self.car.state or {}).get("soc")
            due = force or now >= self._next or soc is not None and abs(soc - (-99 if self._soc is None else self._soc)) >= 5
            if due:
                self._next, self._soc = now + 300, soc
                try:
                    if not await self._build(now):  # kurz nach dem Start sind die Kalender noch nicht da
                        self._next = now + 60
                        return False
                    self.error, self.ts = "", now
                    first = self.next(now)
                    self._next = now + (LIVE_S if first and first["leave"] - now < CLOSE_S else EVERY_S)
                except ProviderError as e:
                    self.error = str(e)
                except Exception as e:  # noqa: BLE001 - ohne Kalender läuft die App weiter
                    LOG.warning("Termine: %s", e)
                    self.error = "Der Kalender antwortet nicht"
            await self._remind(now)
            return due

    # ---------- Termine ----------

    async def _build(self, now):
        home, here = self.car.zone_home(), self.chargers.here()
        events = await self.bridge.events(now, now + AHEAD_S)
        if events is None:
            return False
        ignore = {x.lower() for x in self.s["ignore"]}
        found, skipped, seen = [], [], set()
        for e in sorted(events, key=lambda e: e["start"]):
            title, text = e["title"].strip() or "Termin", " ".join(e["place"].split())
            if e["start"] <= now or not text or (e["start"], title) in seen:
                continue
            seen.add((e["start"], title))
            why = ("von dir ausgenommen" if title[:79].lower() in ignore else "kein Ort zum Hinfahren" if NO_PLACE.search(text)
                   else "nicht mit dem Auto" if NOT_BY_CAR.search(title) else "")
            spot = None if why else await self._where(text, home)
            if spot is None:
                skipped.append({"title": title, "start": e["start"], "place": text[:100], "why": why or "Ort nicht gefunden"})
                continue
            found.append({"title": title, "start": e["start"], "end": max(e["end"], e["start"]), "text": text[:120], "spot": spot})
        rows, ways = await self._chain(found, home, here, now, skipped)
        self.rows, self.skipped, self.charge = rows, skipped, self._charge(ways, now)
        return True

    async def _chain(self, found, home, here, now, skipped):
        """Wege in der richtigen Reihenfolge: von zu Hause zum ersten Termin, von dort zum nächsten und am Ende zurück."""
        rows, ways, last = [], [], None  # last: Zeile, an deren Ort das Auto gerade steht
        away = here and not here.get("home") and not 6 <= local(now).hour < 21
        soc = (self.car.state or {}).get("soc")
        level = soc

        def drive(leg, ts, row):
            nonlocal level
            ways.append({"ts": ts, "pct": leg["pct"], "km": leg["km"], "place": row["place"]})
            if level is not None:
                level -= leg["pct"]
            return None if level is None else round(level)

        async def back():
            nonlocal last
            if last and home and dist((last["lat"], last["lon"]), (home["lat"], home["lon"])) >= NEAR_M:
                last["soc_back"] = drive(await self._leg(last, home, max(now, last["end"]), now), last["end"], last)
            last = None

        for e in found:
            if last and e["start"] - last["end"] >= BREAK_S:
                await back()
            if last:
                origin, name = last, last["title"]
            elif here and e["start"] - now < (NIGHT_S if away else SOON_S):
                origin, name = here, "Zuhause" if here.get("home") else "deinem Standort"
            elif home:
                origin, name = home, "Zuhause"
            else:
                continue
            spot = e["spot"]
            air = dist((origin["lat"], origin["lon"]), (spot["lat"], spot["lon"]))
            if air < NEAR_M:
                skipped.append({"title": e["title"], "start": e["start"], "place": e["text"][:100], "why": "gleich um die Ecke"})
                continue
            buffer = self.s["buffer_min"] * 60
            guess = e["start"] - buffer - air * 1.3 / 15  # rund 54 km/h, für den Verkehr zur richtigen Zeit
            leg = await self._leg(origin, spot, max(now, guess), now)
            leave = e["start"] - buffer - leg["min"] * 60
            before = None if level is None else round(level)
            row = {"id": f"{int(e['start'])}-{e['title'][:40]}", "title": e["title"], "start": e["start"], "end": e["end"], "text": e["text"], "place": spot["name"],
                   "sub": spot.get("sub", ""), "lat": spot["lat"], "lon": spot["lon"], "from": name, "km": round(leg["km"], 1), "min": round(leg["min"]),
                   "delay": round(leg["delay"]), "leave": int(leave), "temp": round(leg["temp"]), "soc0": before, "soc_back": None, "gmaps": gmaps([], spot), "charge_min": 0, "stops": []}
            row["soc1"] = drive(leg, leave, row)
            if level is not None and level < self.reserve:
                row |= await self._stops(origin | {"name": name}, spot, before, leg, row, now, exact=not rows and row["leave"] - now < SOON_S)
                level = row["soc1"]
            rows.append(row)
            last = row
        await back()
        return rows, ways

    async def _stops(self, a, b, soc, leg, row, now, exact):
        """Der Akku reicht nicht bis zum Ziel: kurz vorher mit echten Ladestopps rechnen, davor überschlagen."""
        if exact and soc >= 1:
            key = (round(b["lat"], 3), round(b["lon"], 3), round(a["lat"], 2), round(a["lon"], 2), soc // 3, int(row["start"]))
            if self._plan[0] != key:
                try:
                    plan = await self.planner.plan(a, b, soc, now=max(now, row["leave"] - 2400))
                    self._plan = (key, {"min": round(plan["total_min"]), "charge_min": round(plan["charge_min"]), "soc1": round(plan["arrival_soc"]), "gmaps": plan["gmaps"],
                                        "stops": [s["name"] for s in plan["stops"]], "cost": round(plan["cost"], 2), "rough": False})
                except PlanError as e:
                    LOG.info("Ladestopps zum Termin: %s", e)
                    self._plan = (key, None)
            if self._plan[1]:
                got = self._plan[1]
                return got | {"leave": int(row["start"] - self.s["buffer_min"] * 60 - got["min"] * 60)}
        kwh = (self.reserve + 5 - soc + leg["pct"]) / 100 * self.store.settings["car"]["usable_kwh"]
        extra = kwh / ROUGH_KW * 60
        return {"min": round(leg["min"] + extra), "charge_min": round(extra), "soc1": round(self.reserve), "stops": [], "rough": True, "leave": int(row["leave"] - extra * 60)}

    @property
    def reserve(self):
        return self.store.settings["plan"]["arrival_soc"]

    def _charge(self, ways, now):
        """Reicht der Akku für heute und morgen? Wenn nicht: wie voll er vorher sein muss. Alles Spätere hat noch Zeit."""
        car = self.car.state or {}
        soc, reserve = car.get("soc"), self.reserve
        if soc is None or not ways:
            return None
        last = local(now).date() + dt.timedelta(days=1)
        for day in sorted({local(w["ts"]).date() for w in ways}):
            so_far = [w for w in ways if local(w["ts"]).date() <= day]
            used = sum(w["pct"] for w in so_far)
            if day <= last and soc - used < reserve:
                goal = math.ceil((used + reserve) / 5) * 5
                return {"day": day.isoformat(), "need": round(used), "to": min(100, goal), "over": goal > 100, "km": round(sum(w["km"] for w in so_far)), "both": local(so_far[0]["ts"]).date() < day,
                        "by": int(min(w["ts"] for w in so_far if local(w["ts"]).date() == day)), "place": max(so_far, key=lambda w: w["km"])["place"], "soc": round(soc)}
        return None

    async def _leg(self, a, b, depart, now):
        """Strecke mit Verkehr und Verbrauch beim Wetter zur Abfahrt."""
        close = depart - now < CLOSE_S
        key = (round(a["lat"], 3), round(a["lon"], 3), round(b["lat"], 3), round(b["lon"], 3), "jetzt" if close else int(depart // 10800))
        got = self._legs.get(key)
        if got and now - got["ts"] < (LIVE_S - 60 if close else 12 * 3600):
            return got
        start, end = (a["lat"], a["lon"]), (b["lat"], b["lon"])
        route = await self.providers.route([start, end], self.store.settings["plan"]["cruise_kmh"], depart=depart if depart > now + 300 else None)
        weather = await self.providers.weather([start, end], depart if depart > now + 1800 else None)
        veh = self.planner.vehicle()
        got = {"ts": now, "km": route.metres / 1000, "min": route.secs[-1] / 60, "delay": route.delay / 60, "temp": weather.temp, "pct": profile(route, veh, weather)[-1] / veh.cap * 100}
        self._legs = {k: v for k, v in self._legs.items() if now - v["ts"] < 12 * 3600} | {key: got}
        return got

    def _known(self, text, home):
        """Zuhause, gemerkte Orte und Zonen."""
        low = text.lower().strip()
        if home and low in HOME:
            return home | {"name": "Zuhause"}
        for p in [*self.store.settings["places"], *self.bridge.zones()]:
            if len(p["name"]) >= 4 and re.search(rf"\b{re.escape(p['name'].lower())}\b", low):
                return {"name": p["name"], "sub": p.get("sub", ""), "lat": p["lat"], "lon": p["lon"]}
        return None

    async def find(self, text, home, near):
        """Ort zu einer Frage. Wer fragt, meint einen Ort, deshalb zählt im Zweifel der erste Treffer."""
        spot = self._known(text, home)
        if spot:
            return spot
        hits = await self.providers.search(text, near)
        return nearest([h for h in hits if same_town(text, h)], near) or next(iter(hits), None)

    async def _where(self, text, home):
        """Ort aus dem Freitext des Kalenders: gemerkte Orte, Zonen, dann die Ortssuche. Ergebnisse bleiben gespeichert."""
        low, spot = text.lower(), self._known(text, home)
        if spot:
            return spot
        known, now = self.store.get("geo", {}), self.clock()
        got = known.get(low[:120])
        if not got or now - got["ts"] > (90 if got["spot"] else 1) * 86400:
            near = (home["lat"], home["lon"]) if home else None
            parts = [p.strip() for p in text.split(",")]
            spot = None
            for attempt in dict.fromkeys([text, ", ".join(parts[1:]) if len(parts) > 2 else text]):  # „Praxis Beispiel, Straße 1, Ort“ kennt nicht jeder Dienst
                hits = [h for h in await self.providers.search(attempt, near) if fits(text, h) and (near is None or dist(near, (h["lat"], h["lon"])) < FAR_M)]
                hit = nearest([h for h in hits if same_town(text, h)], near) or next(iter(hits), None)
                if hit:
                    spot = {k: hit[k] for k in ("name", "sub", "lat", "lon")}
                    break
            got = {"ts": int(now), "spot": spot}
            known[low[:120]] = got
            self.store.put("geo", dict(sorted(known.items(), key=lambda x: -x[1]["ts"])[:200]))
        return got["spot"]

    # ---------- Mitteilungen ----------

    def ignore(self, title, on=True):
        """Zu Terminen mit diesem Titel fahre ich nicht mit dem Auto."""
        rest = [x for x in self.s["ignore"] if x.lower() != title.lower()]
        self.store.update_settings({"agenda": {"ignore": (rest + [title])[-40:] if on else rest}})
        self._next = 0.0

    def answer(self, action):
        """Knopf in der Mitteilung. Rückgabe: ob er gemeint war."""
        title = self.store.get("agenda_told")
        if action != SKIP_ACTION or not title:
            return False
        self.store.drop("agenda_told")
        self.ignore(title)
        return True

    def _moving(self, now):
        """Schon unterwegs? Dann braucht niemand eine Erinnerung ans Losfahren."""
        here = self.chargers.here()
        if here and here["src"] == "phone":
            self._trail = [t for t in self._trail if now - t[0] < 420][-20:] + [(now, here["lat"], here["lon"])]
        return bool(self._trail) and dist(self._trail[0][1:], self._trail[-1][1:]) > 800

    async def _remind(self, now):
        moving, old = self._moving(now), self.store.get("agenda_sent", {})
        sent = {k: v for k, v in old.items() if now - v < 3 * 86400}
        due = [r for r in self.rows if r["start"] > now and r["id"] not in sent and r["leave"] - self.s["lead_min"] * 60 <= now]
        if self.s["leave"] and due and not self.trip.active:
            row = due[0]
            here = self.chargers.here()
            if now - row["leave"] > LATE_S or here and dist((here["lat"], here["lon"]), (row["lat"], row["lon"])) < NEAR_M:
                sent[row["id"]] = int(now)
            elif not moving:
                sent[row["id"]] = int(now)
                left = round((row["leave"] - now) / 60)
                self.store.put("agenda_told", row["title"][:79])
                await self.trip.push(f"Losfahren in {left} min" if left >= 2 else "Jetzt losfahren", self.text(row), url=row["gmaps"], tag="leave", channel="Ioniq Termine", icon="mdi:clock-start",
                                     actions=[(SKIP_ACTION, "Nicht mit dem Auto")])
        c, car = self.charge, self.car.state or {}
        if self.s["charge"] and c and 18 <= local(now).hour < 22 and c["by"] - now < 30 * 3600 and not car.get("plugged") and not car.get("charging") and "laden" + c["day"] not in sent:
            sent["laden" + c["day"]] = int(now)
            cheap = self.chargers.cheapest()
            await self.trip.push("Laden einplanen" if c["over"] else "Heute noch laden", self.charge_text(now) + (f" Günstig in der Nähe: {cheap['name']}, {cheap['ct']:.0f} ct." if cheap else ""),
                                 tag="agenda", channel="Ioniq Termine", icon="mdi:battery-alert-variant-outline", path="/ioniq-app#route" if c["over"] else "/ioniq-app#laden")
        if sent != old:
            self.store.put("agenda_sent", sent)

    @staticmethod
    def text(row):
        out = f"{row['title']} um {clock_text(row['start'])} Uhr, {row['place']}. {span(row['min'])} Fahrt"
        more = ([f"{row['delay']} min Stau"] if row["delay"] >= 2 else []) + ([f"{row['charge_min']} min Laden{' bei ' + ' und '.join(row['stops']) if row['stops'] else ''}"] if row["charge_min"] else [])
        out += f", davon {' und '.join(more)}." if more else "."
        return out + (f" Ankunft mit {row['soc1']} % Akku." if row["soc1"] is not None else "")

    def charge_text(self, now=None):
        c = self.charge
        days = (dt.date.fromisoformat(c["day"]) - local(now or self.clock()).date()).days
        when = f"{'heute' if days <= 0 else 'heute und morgen' if c['both'] else 'morgen'} ({c['place']}, {c['km']} km)"
        if c["over"]:
            return f"Für {when} reicht eine volle Ladung nicht. " + ("Lade zwischendurch nach." if c["both"] else "Plane unterwegs einen Ladestopp ein.")
        return f"Für {when} brauchst du rund {c['need']} %, im Akku sind {c['soc']} %. Bis {c['to']} % laden reicht mit Reserve."

    def need(self):
        """Muss vorher noch geladen werden? Nicht, wenn das Auto gerade weit genug lädt."""
        c, car = self.charge, self.car.state or {}
        if not c or c["by"] < self.clock() - 3600 or car.get("charging") and not c["over"] and (car.get("limit_ac") or 100) >= c["to"]:
            return None
        return c | {"title": "Laden einplanen" if c["over"] else f"Bis {c['to']} % laden", "text": self.charge_text()}

    def view(self):
        now = self.clock()
        return {"on": self.s["on"], "next": self.next(now), "rows": [r for r in self.rows if r["start"] > now], "skipped": self.skipped[:12], "charge": self.need(), "ts": self.ts, "error": self.error}
