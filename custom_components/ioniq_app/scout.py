"""Ausschau halten: Wie läuft der Verkehr auf genau dieser Strecke, und gibt es inzwischen etwas Besseres?

Alle paar Minuten fragt die App, wie lange der Rest auf den geplanten Straßen gerade dauert. Kostet ein Stau Zeit, kennt TomTom einen
schnelleren Weg oder ist die letzte Suche eine Weile her, plant sie den Rest still noch einmal, mit dem Akkustand von jetzt. Nur wenn
dabei klar mehr herauskommt als auf der laufenden Route, kommt eine Mitteilung. Gewechselt wird erst, wenn der Fahrer zustimmt.
"""

import asyncio
import logging
from bisect import bisect_right

from .geo import at, course, dist, interp, project, stretch
from .planner import BOTHER, WEIGHT, PlanError, hm
from .providers import road_names

LOG = logging.getLogger("ioniq.scout")
TRAFFIC_S = 300      # so oft fragt die App, wie lange der Rest der Strecke gerade dauert
LATER_S = 600        # ab so viel Verspätung meldet sie sich
LOOK_S = 720         # so oft plant sie den Rest mit seinen Ladestopps neu, auch ohne Stau
HURRY_S = 240        # so viel neuer Stau, und sie sucht sofort
APART_S = 150        # so viel Abstand haben zwei Suchen mindestens
LEAD_S = 120         # so viel Vorlauf bekommt der Fahrer vor der ersten neuen Abzweigung
CLOSE_S = 600        # so kurz vor dem nächsten Halt lohnt sich kein Wechsel mehr
OFFER_S = 1200       # so lange gilt ein Vorschlag
ASIDE_M = 800        # so weit muss ein Weg daneben liegen, um ein anderer zu sein
AGAIN = 1.7          # so viel größer muss der Gewinn sein, damit derselbe Vorschlag noch einmal kommt
FIRST_M = 3000       # näher liegt keine neue Säule, die Zeit zum Reagieren braucht
CLOSED = "ROAD_CLOSURE"
SWAP_ACTION = "IONIQ_SWAP"


def clamp(x, lo, hi):
    return max(lo, min(hi, x))


def euro(x):
    return f"{x:.2f} €".replace(".", ",")


def gains(quick, cheap):
    """Was ein Wechsel bringt und was er kostet, in Worten."""
    out = [(quick, f"{abs(quick):.0f} min {'schneller' if quick > 0 else 'länger'}")] if abs(quick) >= 2.5 else []
    out += [(cheap * 3, f"{euro(abs(cheap))} {'günstiger' if cheap > 0 else 'teurer'}")] if abs(cheap) >= 0.5 else []
    return ", ".join(text for _, text in sorted(out, key=lambda x: -x[0]))


def trouble(jam):
    """Was gerade aufhält: „Stau auf der A31“."""
    if not jam:
        return ""
    what = {CLOSED: "Sperrung", "ROAD_WORK": "Baustelle"}.get(jam["kind"], "Stau")
    return f"{what} auf {'der ' + jam['road'] if jam['road'] else 'deiner Strecke'}"


class Scout:
    """Teil der Fahrt (Trip) und arbeitet mit deren Zustand self.t."""

    def _spots(self):
        """Was noch kommt, der Reihe nach: Säulen und Zwischenziele."""
        return sorted([*self.t["plan"]["stops"][self.t["leg"]:], *self.halts], key=lambda x: x["s"])

    @property
    def pace(self):
        """Wievielmal so lange wie geplant der Rest gerade dauert."""
        jam = self.t.get("jam") or {}
        return jam.get("pace", 1.0) if self.clock() - jam.get("ts", 0) < 6 * TRAFFIC_S else 1.0

    def _ahead(self):
        """Ab diesem Meter darf ein neuer Weg abzweigen."""
        s = self.t["s"]
        return max(s, min(interp(self.track["secs"], self.track["cum"], self.secs(s) + LEAD_S), self.end - 500))

    def _heading(self, s):
        """Fahrtrichtung in Grad: auf der Strecke die der Straße, sonst die der letzten Bewegung. Im Stand keine."""
        t = self.t
        if t["status"] != "drive" or not t["pos"]:
            return None
        if s > t["s"] or not t["off"] and t.get("offset", 0) < 120 and t["s"] > 0:
            return round(course(self.track["pts"], self.track["cum"], s))
        way = t.get("course")
        return way[0] if way and t["pos"]["ts"] - way[1] < 180 else None

    def _rest(self, s=None):
        """Wie die Fahrt ab hier geplant wird: (Start, Akkustand, Angaben). s: erst ab diesem Meter, bis dahin bleibt alles beim Alten."""
        t, wish, tr = self.t, self.t["plan"].get("wish") or {}, self.track
        p, level, now = t["pos"] or {"lat": tr["pts"][0][0], "lon": tr["pts"][0][1]}, self.soc_now(), self.clock()
        if s is not None:
            point = at(tr["pts"], tr["cum"], s)
            p, level, now = {"lat": point[0], "lon": point[1]}, level - self.pct(t["s"], s), now + (self.secs(s) - self.secs(t["s"])) * self.pace
        via = [{k: h[k] for k in ("lat", "lon", "name", "stay")} for h in self.halts if dist((p["lat"], p["lon"]), (h["lat"], h["lon"])) > 160]
        return {"lat": p["lat"], "lon": p["lon"], "name": "Aktuelle Position"}, max(1.0, level), {
            "via": via, "arrival_soc": t["plan"].get("arrival_asked", t["plan"]["arrival_target"]), "exclude": t["exclude"], "load": wish.get("load", ""), "cruise": wish.get("cruise"), "avoid": wish.get("avoid") or (), "pause": wish.get("pause") or (),
            "extra": t["factor"] / self.planner.factor(), "now": now, "only": t["plan"].get("only") or (), "strategy": t["plan"].get("strategy"), "heading": self._heading(t["s"] if s is None else s), "cold": 0.0}

    def _key(self, stop):
        """So heißt eine Säule in einem Plan, der hier beginnt: Hinter Zwischenzielen steht die Etappe dabei."""
        legs = sum(h["s"] < stop["s"] for h in self.halts)
        return f"{stop['id']}@{legs}" if legs else stop["id"]

    # ---------- Verkehr ----------

    async def _measure(self, a, b, after=0):
        """Die Straßen von Meter a bis Meter b mit dem Verkehr von jetzt. None: nicht zu erfahren."""
        tr = self.track
        got = await self.providers.live(stretch(tr["pts"], tr["cum"], a, b), self.t["plan"].get("cruise") or 120, after)
        if not got or not 0.85 < got[0].metres / (b - a) < 1.15:  # sonst hat TomTom andere Straßen getroffen
            return None
        here, other = got
        road = lambda lo, hi: road_names([(n, min(hi, y) - max(lo, x)) for n, x, y in here.roads if min(hi, y) > max(lo, x)]).split(", ")[0]
        return {"more": here.secs[-1] - (self.secs(b) - self.secs(a)), "better": max(0.0, here.secs[-1] - other.secs[-1]) if other else 0.0,
                "jams": [{"road": road(lo, hi), "s": round(a + lo), "end": round(a + hi), "min": round(secs / 60), "kind": kind} for lo, hi, secs, kind in here.jams]}

    async def _traffic(self):
        """Verkehr auf dem Rest der Strecke. Rückgabe: {eta, late, hurry} oder None, wenn nichts zu fragen war."""
        t, now = self.t, self.clock()
        if not t or t["status"] != "drive" or t["off"] or not t["pos"] or now - t["pos"]["ts"] > 300:
            return None
        jam, left = t.get("jam") or {}, self.secs(self.end) - self.secs(t["s"])
        if left < CLOSE_S or now - jam.get("ts", t["started"]) < TRAFFIC_S:
            return None
        before, plan = self.view()["eta"], t["plan"]["id"]
        t["jam"] = jam | {"ts": now}
        marks = [t["s"]]
        for s in (*(x["s"] for x in self._spots()), self.end):
            if s > marks[-1] + 500:
                marks.append(s)
        got = await asyncio.gather(*(self._measure(a, b, 0 if k else self._ahead() - a) for k, (a, b) in enumerate(zip(marks, marks[1:]))))
        known, better, jams = [x for x in got if x], 0.0, []
        if known:
            pace, jams, better = 1 + sum(x["more"] for x in known) / left, [j for x in known for j in x["jams"]], got[0]["better"] if got[0] else 0.0
        else:  # nur die Zeit zwischen den Halten, gleich auf welchem Weg
            trip = await self.providers.travel([(x["lat"], x["lon"]) for x in (t["pos"], *self._spots(), t["dest"])], t["plan"].get("cruise") or 120, [now])
            if not trip or not trip[0]:
                return None
            pace = trip[0][0] / left
        if self.t is not t or t["plan"]["id"] != plan:
            return None
        worst = max(jams, key=lambda j: (j["kind"] == CLOSED, j["min"]), default=None)
        if worst and worst["min"] < 3 and worst["kind"] != CLOSED:
            worst = None
        t["jam"] = {"ts": now, "pace": round(clamp(pace, 0.7, 4.0), 3), "told": jam.get("told") or before, "cause": worst}
        eta = self.view()["eta"]
        closed = bool(worst) and worst["kind"] == CLOSED
        return {"eta": eta, "late": eta - t["jam"]["told"] > LATER_S, "hurry": eta - before > HURRY_S or better >= self.store.settings["notify"]["gain_min"] * 60 or closed}

    # ---------- Etwas Besseres suchen ----------

    def _bend(self, new, s):
        """Wo ein neuer Plan andere Straßen nimmt als der laufende ab Meter s. None: im Grunde dieselbe Strecke."""
        tr, pts, cum = self.track, new["pts"], new["cum"]
        lo, step = max(0, bisect_right(tr["cum"], s - 500) - 1), max(300.0, cum[-1] / 120)
        rows = [(x, project(p, tr["pts"], tr["cum"], lo)[1], p) for x, p in ((k * step, at(pts, cum, k * step)) for k in range(int(cum[-1] // step) + 1))]
        far = [r for r in rows if r[1] > ASIDE_M]
        if len(far) * step < max(3500, 0.05 * cum[-1]):
            return None
        runs = [[far[0]]]  # zusammenhängende Stücke, das längste zählt
        for r in far[1:]:
            if r[0] - runs[-1][-1][0] < 2.5 * step:
                runs[-1].append(r)
            else:
                runs.append([r])
        run = max(runs, key=len)
        x, _, p = max(run, key=lambda r: r[1])
        begin, end = run[0][0], run[-1][0]
        fork, join = (project(at(pts, cum, q), tr["pts"], tr["cum"], lo)[0] for q in (max(0.0, begin - step), min(cum[-1], end + step)))
        cut = lambda roads, a, b: [(n, min(b, d) - max(a, c)) for n, c, d in roads or () if min(b, d) > max(a, c)]
        mine, theirs = cut(new.get("roads"), begin, end), cut(tr.get("roads"), fork, join)
        name = lambda rows, others: road_names([r for r in rows if r[0] not in {o[0] for o in others}]) or road_names(rows)  # was beide benutzen, erklärt den Unterschied nicht
        return {"lat": round(p[0], 6), "lon": round(p[1], 6), "s": round(x), "fork": round(fork), "join": round(join), "road": name(mine, theirs), "old": name(theirs, mine)}

    def _shown(self):
        """Was die Fahrt so, wie sie gerade angezeigt wird, noch kostet: (Minuten, Euro)."""
        seen, paid = self.view(), 0.0
        rows = [r for r in seen["ahead"] if r["kind"] == "stop"]
        for r, s in zip(rows, self.t["plan"]["stops"][self.t["leg"]:]):
            planned = max(1.0, s["soc1"] - s["soc0"])
            paid += max(0.0, s["cost"] + (max(0, r["goal"] - r["soc"]) - planned) * s["kwh"] / planned * (s.get("ct") or 0) / 100)
        return (seen["eta"] - self.clock()) / 60, paid

    async def _lookout(self, hurry=False):
        """Gibt es inzwischen eine bessere Strecke oder Säule? Rückgabe: "" nicht gesucht, "none" nichts gefunden, "offer" vorgeschlagen."""
        t, now = self.t, self.clock()
        if not t:
            return ""
        stop, spots, offer = self.next_stop(), self._spots(), t.get("offer")
        if offer and (now - offer["ts"] > OFFER_S or offer.get("old") and (stop or {}).get("name") != offer["old"] or offer.get("fork") and t["s"] > offer["fork"] + 1500):
            offer = t["offer"] = None
            await self.command("clear_notification", {"tag": "ioniq-offer"})
        until = spots[0]["s"] if spots else self.end
        if offer or t["status"] != "drive" or t["off"] or not t["pos"] or now - t["pos"]["ts"] > 300 or self.secs(until) - self.secs(t["s"]) < CLOSE_S:
            return ""
        if now - t.get("looked", t["started"]) < (APART_S if hurry else LOOK_S) or not hurry and not stop:
            return ""
        t["looked"], t["urgent"], plan = now, False, t["plan"]["id"]
        s = self._ahead()
        here, level, rest = self._rest(s)
        try:
            new = await self._plan(here, level, rest, FIRST_M, ways=True)
        except PlanError as e:
            LOG.info("Bessere Route: %s", e)
            return "none"
        bend = await asyncio.to_thread(self._bend, new["_track"], s)
        if self.t is not t or t["plan"]["id"] != plan or self.next_stop() is not stop:
            return "none"
        first = new["stops"][0] if new["stops"] else None
        moved = (first or {}).get("id") != (stop or {}).get("id")  # eine andere Säule oder gar keine mehr
        if not moved and not bend or new["tight"] and not t["plan"].get("tight"):  # schneller, aber mit knapperem Akku, ist nicht besser
            return "none"
        # Verglichen wird mit dem, was der Fahrer gerade sieht, sonst stimmt das Versprechen nicht
        mins, paid = self._shown()
        took = (self.secs(s) - self.secs(t["s"])) / 60 * self.pace + new["total_min"] + new["stay_min"] + (0 if new["source"]["route"] == "TomTom" else new["drive_min"] * (self.pace - 1))  # nur TomTom kennt den Verkehr schon
        quick, cheap, fewer = mins - took, paid - new["cost"], len(t["plan"]["stops"]) - t["leg"] - len(new["stops"])
        worth = quick + WEIGHT.get(new["strategy"], 3.5) * cheap + BOTHER * fewer
        cause = (t.get("jam") or {}).get("cause")
        closed = bool(cause and bend and cause["kind"] == CLOSED and bend["fork"] < cause["end"] and cause["s"] < bend["join"])
        need = self.store.settings["notify"]["gain_min"] + (BOTHER if t.get("quiet") else 0)
        if not closed and (worth < need + BOTHER or quick < need - 1 and cheap < 1.5 if moved else quick < need or worth < need):
            return "none"
        name, told = f"stop{first and first['id']}" if moved else f"road{bend['road'] or round(bend['lat'], 1)}", t.setdefault("told", {})
        if max(worth, need) < AGAIN * told.get(name, 0):
            return "none"
        told[name] = max(worth, need)
        gain = gains(quick, cheap)
        road = f"Über {bend['road']}{' statt ' + bend['old'] if bend['old'] and bend['old'] != bend['road'] else ''}" if bend and bend["road"] else "Auf einem anderen Weg" if bend and not moved else ""
        load = "" if not moved else f"Laden bei {first['name']}{' statt ' + stop['name'] if stop else ''}" if first else f"Ohne Laden statt über {stop['name']}"
        what = ", ".join(x if not k else x[0].lower() + x[1:] if x.startswith("Ohne") else x for k, x in enumerate(x for x in (road, load) if x))
        why = trouble(cause) if cause and bend and bend["fork"] < cause["end"] and cause["s"] < bend["join"] else ""
        why += f", {cause['min']} min" if why and cause["min"] >= 3 and not closed else ""
        t["offer"] = {"ts": now, "key": first and first["key"], "name": first and first["name"], "old": stop and stop["name"], "road": bend["road"] or "anderer Weg" if bend else "", "fork": bend["fork"] if bend else None,
                      "min": round(quick), "eur": round(cheap, 2), "eta": now + took * 60, "soc": round(new["arrival_soc"]), "gain": gain, "why": why, "text": f"{what}: {gain}" if gain else what}
        self.event("offer", t["offer"]["text"])
        if self.store.settings["notify"]["reroute"]:
            title = trouble(cause) if closed else f"Bessere Route: {gain}"
            await self.push(title, f"{what}. {why + '. ' if why and not closed else ''}Ankunft {hm(t['offer']['eta'])} Uhr mit {new['arrival_soc']:.0f} %.", tag="offer", timeout=OFFER_S, actions=[(SWAP_ACTION, "Übernehmen")])
        return "offer"

    async def survey(self):
        """Verkehr prüfen, nach etwas Besserem suchen und Bescheid geben."""
        news = await self._traffic()
        if news and news["hurry"]:
            self.t["urgent"] = True  # bleibt stehen, bis gesucht wurde
        found = await self._lookout(bool(self.t and self.t.get("urgent")))
        t = self.t
        if not t or not news or not news["late"] or not t.get("jam", {}).get("told"):
            return
        before, t["jam"]["told"] = t["jam"]["told"], news["eta"]
        why = trouble(t["jam"].get("cause"))
        self.event("late", f"{why or 'Verkehr'}: Ankunft {hm(news['eta'])} statt {hm(before)} Uhr")
        if not t.get("offer") and not t.get("quiet") and self.store.settings["notify"]["reroute"]:  # mit einem Vorschlag ist schon alles gesagt
            await self.push("Ankunft später", f"{why or 'Der Verkehr kostet Zeit'}, du bist jetzt um {hm(news['eta'])} statt {hm(before)} Uhr da.{' Einen schnelleren Weg gibt es gerade nicht.' if found == 'none' else ''}", tag="late")

    async def swap(self, yes=True, notify=False):
        """Antwort auf den Vorschlag. notify: Sie kam aus der Mitteilung, dann geht auch die neue Route wieder ans Handy."""
        offer = (self.t or {}).get("offer")
        if not offer:
            return False
        self.t["offer"] = None
        if yes:
            async with self._lock:
                self.t["last_plan"] = 0
                await self._replan("Gewechselt", pin=[offer["key"]] if offer["key"] else (), manual=True, ways=bool(offer.get("road")), lead=FIRST_M)  # mit denselben Angaben wie beim Vorschlag, sonst stimmt das Versprechen nicht
            await self.join()
            if notify:
                if self.store.settings["notify"]["auto_navigate"]:
                    await self.navigate(self.link())
                await self.push("Neue Route", self._describe(self.t["plan"]), url=self.link(), tag="offer")
        self.save()
        return True
