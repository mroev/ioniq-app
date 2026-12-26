"""Der Schreibtisch vor dem Planer: Anfragen prüfen, planen lassen, Pläne aufheben und wiederfinden."""

import json
import math
import time
from collections import OrderedDict

from . import opendata, prices
from .advice import advise
from .geo import at, course, dist, interp, stretch
from .planner import AVOID, WEIGHT
from .energy import LOADS

KEEP_S = 2 * 86400   # so lange lässt sich ein Plan noch starten
SHELF = 4            # so viele Pläne lassen sich ganz wieder öffnen, auch auf einem anderen Gerät


class Bad(Exception):
    """Die Anfrage passt nicht."""


def place(value):
    """Ort aus der Anfrage prüfen."""
    try:
        lat, lon = float(value["lat"]), float(value["lon"])
    except (KeyError, TypeError, ValueError):
        raise Bad("Ort fehlt") from None
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        raise Bad("Ort fehlt")
    return {"lat": lat, "lon": lon, "name": str(value.get("name") or "Ziel")[:80], "sub": str(value.get("sub") or "")[:100]}


def ids(value):
    return [str(x)[:80] for x in value][:30] if isinstance(value, list) else []


def number(value, low, high, text):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not low <= value <= high:
        raise Bad(text)
    return float(value)


def public(plan):
    return {k: v for k, v in plan.items() if k != "_track"}


class Desk:
    def __init__(self, store, planner, car, providers):
        self.store, self.planner, self.car, self.providers = store, planner, car, providers
        self.steps = {}  # was eine laufende Planung gerade tut, je Aufruf
        self.tips = OrderedDict()  # Ratgeber je Plan. Er fragt den Verkehr zu vielen Uhrzeiten ab, das muss nicht bei jedem Antippen sein

    def at_home(self, spot):
        home = self.car.zone_home()
        return bool(home) and dist((spot["lat"], spot["lon"]), (home["lat"], home["lon"])) < 400

    def read(self, body):
        """Anfrage in Angaben für den Planer übersetzen: (Start, Ziel, Akkustand, Angaben, Ankunftszeit)."""
        start, dest = place(body.get("from")), place(body.get("to"))
        soc, now = number(body.get("soc"), 1, 100, "Akkustand fehlt"), time.time()
        via = []
        for v in body.get("via") if isinstance(body.get("via"), list) else []:
            via.append(place(v) | {"stay": int(number(v.get("stay") or 0, 0, 4320, "Aufenthalt höchstens drei Tage"))})
        if len(via) > 6:
            raise Bad("Höchstens sechs Zwischenziele")
        back = body.get("back")
        if back is not None:  # hin und zurück: Das Ziel wird zum Zwischenziel
            via.append(dest | {"stay": int(number(back, 0, 4320, "Aufenthalt höchstens drei Tage"))})
            dest = start | {"name": "Zuhause" if self.at_home(start) else "Zurück zum Start"}
        options = {"via": via, "exclude": ids(body.get("exclude")), "pin": ids(body.get("pin")), "only": ids(body.get("only")), "avoid": [x for x in ids(body.get("avoid")) if x in AVOID], "pause": ids(body.get("pause")),
                   "load": body.get("load") if body.get("load") in LOADS else "", "strategy": body.get("strategy") if body.get("strategy") in WEIGHT else None}
        if body.get("arrival_soc") is not None:
            options["arrival_soc"] = number(body["arrival_soc"], 3, 90, "Reserve fehlt")
        if body.get("cruise") is not None:
            options["cruise"] = number(body["cruise"], 80, 170, "Tempo zwischen 80 und 170")
        horizon = "Höchstens zwei Monate im Voraus"
        arrive = body.get("arrive")
        if arrive is not None:
            arrive = number(arrive, now - 86400, now + 60 * 86400, horizon)
        elif body.get("depart") is not None:
            options["now"] = max(now, number(body["depart"], now - 86400, now + 60 * 86400, horizon))
        return start, dest, soc, options, arrive

    async def plan(self, body):
        """Planen und den Zwischenstand unter body["token"] bereithalten."""
        token = str(body.get("token") or "")[:40]
        start, dest, soc, options, arrive = self.read(body)
        note = self.steps.setdefault(token, {"text": ""}) if token else {}
        try:
            options |= {"variants": True, "step": lambda text: note.update(text=text), "show": lambda preview: note.update(preview=preview)}
            result = await (self.planner.plan_by(arrive, start, dest, soc, **options) if arrive else self.planner.plan(start, dest, soc, **options))
        finally:
            self.steps.pop(token, None)
        self._remember(body)
        full = public(result) | {"variants": [{"tags": v["tags"], "plan": public(v["plan"]) if v["plan"]["id"] != result["id"] else None} for v in result["variants"]], "credit": opendata.CREDIT}
        self._file([result] + [v["plan"] | {k: result[k] for k in ("strategy", "only")} for v in result["variants"] if v["plan"]["id"] != result["id"]], full, body)
        return full

    def _remember(self, body):
        goal = place(body["to"])
        if goal["name"] != "Zuhause" and not any(p["name"] == goal["name"] for p in self.store.settings["places"]):
            self.store.put("recent", ([goal] + [r for r in self.store.get("recent", []) if r["name"] != goal["name"]])[:6])

    def _file(self, plans, full=None, body=None):
        now = int(time.time())
        for one in plans:
            slim = {k: v for k, v in one.items() if k not in ("variants", "way")}
            self.store.run("INSERT OR REPLACE INTO plans VALUES(?,?,?)", (one["id"], now, json.dumps(slim)))
        if full:
            ask = {k: body.get(k) for k in ("from", "to", "via", "back", "soc", "arrival_soc", "depart", "arrive", "exclude", "pin", "only", "avoid", "pause", "load", "cruise", "strategy") if body.get(k) not in (None, [], "")}
            self.store.run("INSERT OR REPLACE INTO plans VALUES(?,?,?)", ("voll:" + full["id"], now, json.dumps(full | {"ask": ask, "made": now})))
            self.store.run("DELETE FROM plans WHERE id LIKE 'voll:%' AND id NOT IN (SELECT id FROM plans WHERE id LIKE 'voll:%' ORDER BY ts DESC, rowid DESC LIMIT ?)", (SHELF,))
        self.store.run("DELETE FROM plans WHERE ts < ? OR id NOT LIKE 'voll:%' AND rowid NOT IN (SELECT rowid FROM plans WHERE id NOT LIKE 'voll:%' ORDER BY ts DESC, rowid DESC LIMIT 32)", (now - KEEP_S,))

    def shelf(self):
        """Zuletzt geplant, das Neueste zuerst."""
        out = []
        for row in self.store.rows("SELECT data FROM plans WHERE id LIKE 'voll:%' ORDER BY ts DESC, rowid DESC"):
            p = json.loads(row["data"])
            goal = p["ask"]["to"]
            out.append({"id": p["id"], "name": goal.get("name") or "Ziel", "back": p["ask"].get("back") is not None, "min": round(p["total_min"]), "eur": round(p["cost"], 2), "stops": len(p["stops"]), "made": p["made"], "leave": p["ts"]})
        return out

    def open(self, plan_id):
        row = self.store.one("SELECT data FROM plans WHERE id=?", ("voll:" + str(plan_id),))
        if not row:
            raise Bad("Der Plan ist abgelaufen. Bitte neu berechnen")
        return json.loads(row["data"])

    def startable(self, plan_id):
        row = self.store.one("SELECT data FROM plans WHERE id=?", (str(plan_id or ""),))
        if not row or str(plan_id).startswith("voll:"):
            raise Bad("Der Plan ist abgelaufen. Bitte neu berechnen")
        return json.loads(row["data"])

    async def adjust(self, body):
        """Ein Ladeziel von Hand."""
        plan = await self.planner.adjust(str(body.get("plan_id") or ""), {str(body.get("key") or "")[:80]: math.floor(number(body.get("soc"), 10, 100, "Ladeziel fehlt"))})
        self._file([plan])
        return public(plan)

    async def trial(self, body):
        """Probefahrt: planen, den Verkehr auf genau dieser Strecke messen und von unterwegs noch einmal planen, wie es die App beim Fahren tut.

        Gemerkt wird davon nichts. Gedacht für „Dienste prüfen“ und die Fehlersuche mit echten Antworten."""
        start, dest, soc, options, _ = self.read(body)
        secs = {}

        async def timed(name, job):
            began = time.monotonic()
            got = await job
            secs[name] = round(time.monotonic() - began, 1)
            return got

        def slim(p):
            return {k: p[k] for k in ("km", "total_min", "drive_min", "arrival_soc", "low", "tight", "cost", "per100", "road", "source", "warnings", "extras", "weather", "climb")} | {
                "line": len(p["_track"]["pts"]), "stops": [{k: x[k] for k in ("name", "kw", "s", "soc0", "soc1", "min", "ct", "cost", "avail")} for x in p["stops"]]}

        plan = await timed("plan", self.planner.plan(start, dest, soc, **options))
        tr = plan["_track"]
        end = tr["cum"][-1]
        got = await timed("live", self.providers.live(stretch(tr["pts"], tr["cum"], 0, end), plan["cruise"], 3000))
        live = got and {"metres": round(got[0].metres / end, 3), "min": round(got[0].secs[-1] / 60, 1), "planned": round(tr["secs"][-1] / 60, 1), "roads": len([r for r in got[0].roads if r[0]]),
                        "jams": [[round(a / 1000, 1), round(b / 1000, 1), round(t / 60, 1), kind] for a, b, t, kind in got[0].jams],
                        "better": got[1] and {"min": round((got[0].secs[-1] - got[1].secs[-1]) / 60, 1), "via": got[1].via}}
        s = end * number(body.get("share", 0.25), 0, 0.9, "Anteil zwischen 0 und 0,9")
        here = at(tr["pts"], tr["cum"], s)
        level = soc - interp(tr["cum"], tr["kwh"], s) / tr["cap"] * 100 + sum(x["soc1"] - x["soc0"] for x in plan["stops"] if x["s"] < s)
        rest = await timed("rest", self.planner.plan({"lat": here[0], "lon": here[1], "name": "Unterwegs"}, dest, max(1.0, level), ways=True, lead=9000, heading=round(course(tr["pts"], tr["cum"], s)), cold=0.0, **options))
        return {"secs": secs, "plan": slim(plan), "live": live, "rest": slim(rest) | {"from": round(s), "soc": round(level, 1), "left_min": round((tr["secs"][-1] - interp(tr["cum"], tr["secs"], s)) / 60, 1)}}

    async def advice(self, plan_id):
        entry = self.planner.memo.get(plan_id)
        home = entry and self.at_home(entry[0].job.wish.start)
        price = prices.own_price(self.store.settings, "Zuhause", time.strftime("%Y-%m-%d")) if home else None
        known = self.tips.get(plan_id)
        if not known or time.time() - known[0] > 600:
            known = self.tips[plan_id] = (time.time(), await advise(self.planner, plan_id, price[0] if price else 30.0 if home else None))
            while len(self.tips) > 24:
                self.tips.popitem(last=False)
        return known[1]
