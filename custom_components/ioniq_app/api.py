"""Seiten und Schnittstelle der App unter /ioniq und /api/ioniq_app."""

import json
import logging
import time

from aiohttp import web

from homeassistant.components.http import KEY_HASS, HomeAssistantView

from . import opendata, prices
from .const import DOMAIN, VERSION
from .planner import WEIGHT, PlanError
from .providers import ProviderError
from .store import KEYS, Invalid

LOG = logging.getLogger(__name__)
TYPES = {"index.html": "text/html", "sw.js": "text/javascript", "manifest.webmanifest": "application/manifest+json"}
CSP = ("default-src 'self'; script-src 'self' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://tiles.openfreemap.org; "
       "connect-src 'self' https://tiles.openfreemap.org; font-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'")


class PageView(HomeAssistantView):
    """Die App selbst. Enthält keine Daten, deshalb ohne Anmeldung."""

    url = "/ioniq"
    extra_urls = ["/ioniq/", "/ioniq/{name}"]
    name = "ioniq:page"
    requires_auth = False

    def __init__(self, files):
        self.files = files

    async def get(self, request, name="index.html"):
        if request.path == "/ioniq":
            raise web.HTTPFound("/ioniq/")
        if name not in self.files:
            raise web.HTTPNotFound
        headers = {"Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer"}
        if name == "index.html":
            headers["Content-Security-Policy"] = CSP
            headers["Permissions-Policy"] = "geolocation=(self)"
        return web.Response(body=self.files[name], content_type=TYPES[name], charset="utf-8", headers=headers)


class Bad(Exception):
    pass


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


class ApiView(HomeAssistantView):
    """Alle Aufrufe brauchen eine Anmeldung bei Home Assistant."""

    url = "/api/ioniq_app/{path:.*}"
    name = "api:ioniq_app"

    async def _run(self, request, path):
        entries = request.app[KEY_HASS].config_entries.async_loaded_entries(DOMAIN)
        if not entries:
            return self.json_message("Die Ioniq App ist in Home Assistant ausgeschaltet", 503)
        hub = entries[0].runtime_data
        handler = ROUTES.get((request.method, path.split("/")[0]))
        if handler is None:
            return self.json_message("Unbekannte Adresse", 404)
        body = {}
        if request.method != "GET":
            try:
                raw = await request.read()
                body = json.loads(raw) if raw else {}
            except ValueError:
                return self.json_message("Ungültige Anfrage", 400)
            if not isinstance(body, dict):
                return self.json_message("Ungültige Anfrage", 400)
        try:
            return self.json(await handler(hub, request, path.split("/")[1:], body))
        except (Bad, Invalid) as err:
            return self.json_message(str(err), 400)
        except (PlanError, ProviderError) as err:
            return self.json_message(str(err), 422)

    get = post = put = patch = delete = _run


def public(plan):
    return {k: v for k, v in plan.items() if k != "_track"}


async def state(hub, _request, _rest, _body):
    s = hub.store.settings
    return {
        "version": VERSION, "now": time.time(), "car": hub.car.state, "problem": hub.car.problem, "consumption": hub.car.consumption(), "leasing": hub.car.leasing(),
        "charges": hub.car.charge_stats(), "trip": hub.trip.view(), "phone": (hub.car.phone() or {}).get("name"), "car_name": s["car"]["name"],
        "home": hub.car.zone_home(), "cap": s["car"]["usable_kwh"],
        "agenda": {"next": hub.agenda.next(), "charge": hub.agenda.need()}, "km": {"today": hub.journal.today(), "week": hub.journal.week(), "month": hub.journal.month()},
        "links": {"bad": [b["name"] for b in hub.guard.view()["bad"]], "fine": hub.guard.fine}, "update": hub.release.available,
    }


async def agenda(hub, _request, rest, body):
    if rest and rest[0] == "ignore":  # „Dahin fahre ich nicht mit dem Auto“ und zurück
        title, old = str(body.get("title") or "")[:79], hub.agenda.s["ignore"]
        if not title:
            raise Bad("Titel fehlt")
        rest_ = [x for x in old if x.lower() != title.lower()]
        hub.store.update_settings({"agenda": {"ignore": (rest_ + [title])[-40:] if body.get("on") is not False else rest_}})
    if body or rest:
        await hub.run(hub.agenda, "Termine", force=True)
    s = hub.agenda.s
    return hub.agenda.view() | {"settings": {k: s[k] for k in ("on", "leave", "charge", "lead_min", "buffer_min")}}


async def journeys(hub, _request, _rest, _body):
    return hub.journal.view()


async def links(hub, _request, rest, body):
    if rest and rest[0] == "check":
        await hub.run(hub.guard, "Verbindungen", force=True)
    return hub.guard.view() | {"notify": hub.guard.s["notify"]}


async def update(hub, _request, rest, _body):
    if rest and rest[0] == "check":
        await hub.run(hub.release, "Update", force=True)
    return {"version": VERSION, "latest": hub.release.latest, "available": hub.release.available, "repo": hub.release.repo, "driving": hub.trip.active}


async def history(hub, request, _rest, _body):
    days = max(1, min(60, int(request.query.get("days", "7")) if request.query.get("days", "7").isdigit() else 7))
    rows = hub.store.rows("SELECT ts, soc, charging FROM readings WHERE ts > ? ORDER BY ts", (int(time.time()) - days * 86400,))
    step = max(1, len(rows) // 400)
    return {"days": days, "points": [[r["ts"], r["soc"], r["charging"]] for i, r in enumerate(rows) if i % step == 0 or i == len(rows) - 1]}


async def charges(hub, _request, rest, body):
    if rest and body:
        row = hub.store.one("SELECT * FROM charges WHERE id=?", (int(rest[0]),)) if rest[0].isdigit() else None
        if not row:
            raise Bad("Ladevorgang nicht gefunden")
        if body.get("delete") is True:
            hub.store.run("DELETE FROM charges WHERE id=?", (row["id"],))
        else:
            place_, kwh, ct = str(body.get("place", row["place"]))[:60], body.get("kwh_in", row["kwh_in"]), body.get("ct", row["ct"])
            hub.store.run("UPDATE charges SET place=?, kwh_in=?, ct=?, label=?, edited=1 WHERE id=?",
                          (place_, number(kwh, 0, 300, "Energie fehlt"), number(ct, 0, 300, "Preis fehlt"), "eingetragen", row["id"]))
    return {"rows": hub.store.rows("SELECT * FROM charges ORDER BY start DESC LIMIT 300"), "stats": hub.car.charge_stats()}


async def settings_get(hub, _request, _rest, _body):
    out = json.loads(json.dumps(hub.store.settings))
    for key in KEYS:
        out[key] = "gesetzt" if out[key] else ""
    cars = [{"id": k, "name": c["name"] or "Auto", "source": c["source"]} for k, c in hub.car.cars.items()]
    phones = [{"id": p["id"], "name": p["name"], "tracker": bool(p["tracker"]), "auto": "car_battery" in p["auto"]} for p in hub.bridge.phones()]
    return {"settings": out, "catalog": prices.catalog(time.strftime("%Y-%m-%d")), "catalog_date": prices.AS_OF, "cars": cars, "phones": phones, "learned": hub.car.learned(), "events": hub.store.rows("SELECT * FROM events ORDER BY ts DESC LIMIT 40"), "fuel": hub.fuel.view()}


async def settings_put(hub, request, rest, body):
    for key in KEYS:
        if body.get(key) == "gesetzt":
            body.pop(key)
    hub.store.update_settings(body)
    if "fuel_key" in body or "fuel" in body:
        await hub.fuel_tick(force=True)
    if "agenda" in body:
        await hub.run(hub.agenda, "Termine", force=True)
    return await settings_get(hub, request, rest, body)


async def search(hub, request, _rest, _body):
    near = hub.car.state or {}
    home = hub.car.zone_home() or {}
    lat, lon = near.get("lat") or home.get("lat"), near.get("lon") or home.get("lon")
    return {"places": await hub.providers.search(request.query.get("q", ""), (lat, lon) if lat else None)}


STEPS = {}  # was eine laufende Planung gerade tut, je Aufruf


async def progress(_hub, request, _rest, _body):
    return {"text": STEPS.get(request.query.get("t", ""), "")}


async def plan(hub, _request, _rest, body):
    token = str(body.get("token") or "")[:40]
    try:
        return await planned(hub, body, lambda text: STEPS.update({token: text}) if token else None)
    finally:
        STEPS.pop(token, None)


async def planned(hub, body, step):
    start, dest = place(body.get("from")), place(body.get("to"))
    soc = number(body.get("soc"), 1, 100, "Akkustand fehlt")
    arrival, depart = body.get("arrival_soc"), body.get("depart")
    if arrival is not None:
        arrival = number(arrival, 3, 90, "Reserve fehlt")
    now = time.time()
    if depart is not None:
        depart = number(depart, now - 86400, now + 60 * 86400, "Abfahrt höchstens zwei Monate im Voraus")
    result = await hub.planner.plan(start, dest, soc, arrival_soc=arrival, exclude=ids(body.get("exclude")), pin=ids(body.get("pin")), only=ids(body.get("only")),
                                    strategy=body.get("strategy") if body.get("strategy") in WEIGHT else None, now=max(now, depart) if depart else None, variants=True, step=step)
    keep = [result] + [v["plan"] | {k: result[k] for k in ("strategy", "only")} for v in result["variants"] if v["plan"]["id"] != result["id"]]
    for one in keep:
        slim = {k: v for k, v in one.items() if k not in ("variants", "way")}
        hub.store.run("INSERT OR REPLACE INTO plans VALUES(?,?,?)", (one["id"], int(now), json.dumps(slim)))
    hub.store.run("DELETE FROM plans WHERE ts < ? OR rowid NOT IN (SELECT rowid FROM plans ORDER BY ts DESC, rowid DESC LIMIT 16)", (int(now) - 2 * 86400,))
    recent = [r for r in hub.store.get("recent", []) if r["name"] != dest["name"]]
    if not any(p["name"] == dest["name"] for p in hub.store.settings["places"]) and dest["name"] != "Zuhause":
        hub.store.put("recent", ([dest] + recent)[:6])
    # Der erste Vorschlag ist der Plan selbst, er steht nicht noch einmal in der Liste
    return public(result) | {"variants": [{"tags": v["tags"], "plan": public(v["plan"]) if v["plan"]["id"] != result["id"] else None} for v in result["variants"]], "credit": opendata.CREDIT}


async def here(hub, request, _rest, _body):
    at = await hub.chargers.locate() if request.query.get("fresh") == "1" else hub.chargers.here()
    if at is None:
        raise Bad("Kein Standort bekannt. In der Home-Assistant-App den Standort freigeben oder einen Start wählen")
    return at


def query(request, key, low, high, default=None):
    """Zahl aus der Adresse."""
    try:
        value = float(request.query[key])
    except (KeyError, ValueError):
        return default
    return value if low <= value <= high else default


async def chargers(hub, request, _rest, _body):
    lat, lon = query(request, "lat", -90, 90), query(request, "lon", -180, 180)
    at = {"lat": lat, "lon": lon, "src": "given"} if lat is not None and lon is not None else hub.chargers.here()
    if at is None:
        raise Bad("Kein Standort bekannt")
    live = request.query.get("live") == "1"
    rows, complete = await hub.chargers.around(at["lat"], at["lon"], query(request, "r", 1, 50, 15), query(request, "soc", 1, 100), query(request, "to", 20, 100, 80),
                                               fresh=180 if live else 7 * 86400, budget=20 if live else 6)
    return {"at": at, "sites": rows, "live": live, "complete": complete, "ts": int(time.time()), "credit": opendata.CREDIT}


async def recent(hub, _request, _rest, _body):
    return {"places": hub.store.settings["places"], "recent": hub.store.get("recent", []), "home": hub.car.zone_home(), "me": hub.chargers.here()}


async def trip_get(hub, _request, _rest, _body):
    return hub.trip.view()


async def trip_post(hub, _request, rest, body):
    action, trip = (rest or [""])[0], hub.trip
    if action == "start":
        row = hub.store.one("SELECT data FROM plans WHERE id=?", (str(body.get("plan_id", "")),))
        if not row:
            raise Bad("Der Plan ist abgelaufen. Bitte neu berechnen")
        return await trip.start(json.loads(row["data"]))
    if not trip.active:
        return trip.view()
    if action == "stop":
        await trip.stop()
    elif action == "position":
        ts = body.get("ts")
        await trip.position(number(body.get("lat"), -90, 90, "Position fehlt"), number(body.get("lon"), -180, 180, "Position fehlt"),
                            body.get("acc") if isinstance(body.get("acc"), (int, float)) else 30, ts / 1000 if isinstance(ts, (int, float)) and ts > 1e12 else None)
    elif action == "soc":
        await trip.manual_soc(number(body.get("soc"), 1, 100, "Akkustand fehlt"))
    elif action == "replan":
        await trip.replan(exclude=ids(body.get("exclude")), pin=ids(body.get("pin")))
    else:
        raise Bad("Unbekannte Aktion")
    return trip.view()


async def test(hub, _request, rest, _body):
    if rest and rest[0] == "push":
        if not await hub.trip.push("Ioniq App", "Mitteilungen kommen an.", tag="test"):
            raise Bad("Kein Handy gewählt oder Home Assistant nimmt die Mitteilung nicht an")
        return {"ok": True}
    checks = await hub.providers.check()
    if hub.fuel.active:
        await hub.fuel_tick(force=True)
        f = hub.fuel.view()
        checks.append({"name": "Tankpreise (Tankerkönig)", "ok": not f["error"], "text": f["error"] or f"{f['count']} Tankstellen im Umkreis"})
    return {"checks": checks}


ROUTES = {
    ("GET", "state"): state, ("GET", "history"): history, ("GET", "charges"): charges, ("PATCH", "charges"): charges, ("GET", "settings"): settings_get,
    ("PUT", "settings"): settings_put, ("GET", "search"): search, ("GET", "places"): recent, ("POST", "plan"): plan, ("GET", "progress"): progress, ("GET", "trip"): trip_get,
    ("POST", "trip"): trip_post, ("POST", "test"): test, ("GET", "here"): here, ("GET", "chargers"): chargers, ("GET", "agenda"): agenda, ("POST", "agenda"): agenda,
    ("GET", "journeys"): journeys, ("GET", "links"): links, ("POST", "links"): links, ("GET", "update"): update, ("POST", "update"): update,
}
