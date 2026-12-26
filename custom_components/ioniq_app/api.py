"""Seiten und Schnittstelle der App unter /ioniq und /api/ioniq_app."""

import json
import logging
import time

from aiohttp import web

from homeassistant.components.http import KEY_HASS, HomeAssistantView

from . import opendata, prices
from .const import DOMAIN, VERSION
from .desk import Bad, ids, number
from .pause import WISHES
from .planner import PlanError
from .providers import ProviderError
from .store import KEYS, Invalid
from .training import TrainingError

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


class TrainingPageView(HomeAssistantView):
    """Das Trainingsdashboard. Liegt außerhalb von /ioniq/, damit der Offline-Speicher der App es nicht für seine Startseite hält."""

    url = "/training"
    name = "ioniq:training"
    requires_auth = False

    def __init__(self, page):
        self.page = page

    async def get(self, _request):
        return web.Response(body=self.page, content_type="text/html", charset="utf-8", headers={
            "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
            "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'"})


class ApiView(HomeAssistantView):
    """Alle Aufrufe brauchen eine Anmeldung bei Home Assistant."""

    url = "/api/ioniq_app/{path:.*}"
    name = "api:ioniq_app"

    async def _run(self, request, path):
        entries = request.app[KEY_HASS].config_entries.async_loaded_entries(DOMAIN)
        if not entries:
            return self.json_message("Die Ioniq App ist in Home Assistant ausgeschaltet", 503)
        hub = entries[0].runtime_data
        user = request.get("hass_user")
        if hub.access.limited(user):
            return self.json_message("Das ist nur für den Besitzer", 403)
        handler = ROUTES.get((request.method, path.split("/")[0]))
        if path.split("/")[0] in ("access", "training") and not (user and user.is_admin):
            return self.json_message("Das dürfen nur Verwalter", 403)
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


async def state(hub, _request, _rest, _body):
    s = hub.store.settings
    return {
        "version": VERSION, "now": time.time(), "car": hub.car.state, "problem": hub.car.problem, "consumption": hub.car.consumption(), "leasing": hub.car.leasing(),
        "charges": hub.car.charge_stats(), "trip": hub.trip.view(), "phone": (hub.car.phone() or {}).get("name"), "car_name": s["car"]["name"],
        "home": hub.car.zone_home(), "cap": s["car"]["usable_kwh"], "plan": {k: s["plan"][k] for k in ("cruise_kmh", "strategy", "arrival_soc")}, "tomtom": bool(s["tomtom_key"]),
        "agenda": {"next": hub.agenda.next(), "charge": hub.agenda.need()}, "km": {"today": hub.journal.today(), "week": hub.journal.week(), "month": hub.journal.month()},
        "links": {"bad": [b["name"] for b in hub.guard.view()["bad"]], "fine": hub.guard.fine}, "update": hub.release.available, "pulse": hub.pulse.view(),
    }


async def fresh(hub, request, rest, body):
    """Beim Öffnen der App oder auf Knopfdruck: neue Werte vom Auto holen."""
    await hub.pulse.fresh(wake=body.get("wake") is True)
    return await state(hub, request, rest, body)


async def agenda(hub, _request, rest, body):
    if rest and rest[0] == "ignore":  # „Dahin fahre ich nicht mit dem Auto“ und zurück
        title = str(body.get("title") or "")[:79]
        if not title:
            raise Bad("Titel fehlt")
        hub.agenda.ignore(title, body.get("on") is not False)
    if body or rest:
        await hub.run(hub.agenda, "Termine", force=True)
    s = hub.agenda.s
    return hub.agenda.view() | {"settings": {k: s[k] for k in ("on", "leave", "charge", "lead_min", "buffer_min")}}


async def journeys(hub, _request, _rest, _body):
    return hub.journal.view()


async def usage(hub, _request, _rest, _body):
    """Was das Auto braucht und woher die App das weiß."""
    return hub.car.usage()


async def links(hub, _request, rest, body):
    if rest and rest[0] == "check":
        await hub.run(hub.guard, "Verbindungen", force=True)
    return hub.guard.view() | {"notify": hub.guard.s["notify"]}


async def access_get(hub, _request, _rest, _body):
    return await hub.access.view()


async def access_put(hub, request, rest, body):
    """Was ein Benutzer sehen darf. wish: null hebt die Einschränkung auf."""
    try:
        await hub.access.limit(body.get("user"), body.get("wish"))
    except ValueError as e:
        raise Bad(str(e)) from None
    return await hub.access.view()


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
    return {"settings": out, "catalog": prices.catalog(time.strftime("%Y-%m-%d")), "catalog_date": prices.AS_OF, "cars": cars, "phones": phones, "thermometers": [{"id": t["id"], "name": t["name"]} for t in hub.car.thermometers], "events": hub.store.rows("SELECT * FROM events ORDER BY ts DESC LIMIT 40"), "fuel": hub.fuel.view()}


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


async def crowd(hub, request, rest, _body):
    """Wie voll eine Säule über den Tag ist, zuletzt benutzt, Störungen."""
    when = request.query.get("t", "")
    return hub.providers.open.crowd.day((rest or [""])[0][:80], float(when) if when.replace(".", "", 1).isdigit() and float(when) < 4e9 else time.time())


async def picked(hub, _request, rest, _body):
    """Diesen Vorschlag hat der Fahrer in Google Maps geöffnet. Fährt er damit los, begleitet die App genau den."""
    hub.store.put("picked", (rest or [""])[0][:40])
    return {}


async def progress(hub, request, _rest, _body):
    return hub.desk.steps.get(request.query.get("t", ""), {"text": ""})


async def plan(hub, _request, _rest, body):
    return await hub.desk.plan(body)


async def plan_open(hub, _request, rest, _body):
    """Ohne Angabe die zuletzt geplanten Fahrten, mit Kennung ein ganzer Plan."""
    return hub.desk.open(rest[0]) if rest and rest[0] else {"plans": hub.desk.shelf()}


async def adjust(hub, _request, _rest, body):
    return await hub.desk.adjust(body)


async def advice(hub, _request, rest, _body):
    return await hub.desk.advice(rest[0] if rest else "")


async def nearby(hub, request, _rest, _body):
    lat, lon = query(request, "lat", -90, 90), query(request, "lon", -180, 180)
    if lat is None or lon is None:
        raise Bad("Ort fehlt")
    return {"rows": await hub.providers.nearby(lat, lon, query(request, "t", 0, 4e9))}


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


async def pauses(hub, request, _rest, _body):
    """Was es rund um die Säulen in der Liste zu essen, zu kaufen und an Toiletten gibt: {Säule: {Wunsch: {name, kind, m}}}."""
    lat, lon = query(request, "lat", -90, 90), query(request, "lon", -180, 180)
    if lat is None or lon is None:
        raise Bad("Ort fehlt")
    rows, _ = await hub.chargers.around(lat, lon, query(request, "r", 1, 50, 15), fresh=7 * 86400, budget=6)
    rows = [r for r in rows if r["ac"] == (request.query.get("ac") == "1")][:120]
    note, now, look = await hub.planner.pause.load(rows), time.time(), hub.planner.pause.at
    return {"whole": not note, "sites": {r["id"]: {w: x for w, x in look(r, now + r["drive"] * 60, tuple(WISHES)).items() if x} for r in rows}}


async def recent(hub, _request, _rest, _body):
    return {"places": hub.store.settings["places"], "recent": hub.store.get("recent", []), "home": hub.car.zone_home(), "me": hub.chargers.here(), "plans": hub.desk.shelf()}


async def trip_get(hub, _request, _rest, _body):
    return hub.trip.view()


async def trip_post(hub, _request, rest, body):
    action, trip = (rest or [""])[0], hub.trip
    if action == "start":
        return await trip.start(hub.desk.startable(body.get("plan_id")))
    if not trip.active:
        return trip.view()
    if action == "stop":
        await trip.leave("Fahrt beendet")
    elif action == "position":
        ts = body.get("ts")
        await trip.position(number(body.get("lat"), -90, 90, "Position fehlt"), number(body.get("lon"), -180, 180, "Position fehlt"),
                            body.get("acc") if isinstance(body.get("acc"), (int, float)) else 30, ts / 1000 if isinstance(ts, (int, float)) and ts > 1e12 else None)
    elif action == "soc":
        await trip.manual_soc(number(body.get("soc"), 1, 100, "Akkustand fehlt"))
    elif action == "go":
        trip.go()
        trip.save()
    elif action == "skip":
        await trip.skip_halt()
    elif action == "swap":
        await trip.swap(body.get("yes") is not False)
    elif action == "join":
        await trip.join()
        trip.save()
    elif action == "wrong":
        await trip.leave()
    elif action == "replan":
        await trip.replan(exclude=ids(body.get("exclude")), pin=ids(body.get("pin")))
    else:
        raise Bad("Unbekannte Aktion")
    return trip.view()


async def test(hub, _request, rest, body):
    if rest and rest[0] == "push":
        if not await hub.trip.rehearse():
            raise Bad("Kein Handy gewählt oder Home Assistant nimmt die Mitteilung nicht an")
        return {"ok": True}
    if rest and rest[0] == "maps":
        await hub.trip.maps()
        return {"ok": True}
    if rest and rest[0] == "drive":
        return await hub.desk.trial(body)
    checks = await hub.providers.check()
    if hub.fuel.active:
        await hub.fuel_tick(force=True)
        f = hub.fuel.view()
        checks.append({"name": "Tankpreise (Tankerkönig)", "ok": not f["error"], "text": f["error"] or f"{f['count']} Tankstellen im Umkreis"})
    return {"checks": checks}


async def training_get(hub, _request, _rest, _body):
    return hub.training.settings() | {"version": VERSION}


async def training_put(hub, _request, _rest, body):
    try:
        return hub.training.save(body)
    except TrainingError as err:
        raise Bad(str(err)) from None


async def training_call(hub, _request, rest, body):
    given = body.get("input")
    return await hub.training.call((rest or [""])[0], given if isinstance(given, dict) else {}, body.get("refresh") is True)


ROUTES = {
    ("GET", "training"): training_get, ("PUT", "training"): training_put, ("POST", "training"): training_call,
    ("GET", "state"): state, ("GET", "history"): history, ("GET", "charges"): charges, ("PATCH", "charges"): charges, ("GET", "settings"): settings_get,
    ("POST", "fresh"): fresh, ("PUT", "settings"): settings_put, ("GET", "search"): search, ("GET", "places"): recent, ("POST", "plan"): plan, ("GET", "plan"): plan_open, ("POST", "adjust"): adjust, ("GET", "advice"): advice, ("GET", "nearby"): nearby, ("GET", "pauses"): pauses, ("GET", "progress"): progress, ("GET", "crowd"): crowd, ("POST", "picked"): picked, ("GET", "trip"): trip_get,
    ("POST", "trip"): trip_post, ("POST", "test"): test, ("GET", "here"): here, ("GET", "chargers"): chargers, ("GET", "agenda"): agenda, ("POST", "agenda"): agenda,
    ("GET", "access"): access_get, ("PUT", "access"): access_put, ("GET", "journeys"): journeys, ("GET", "usage"): usage, ("GET", "links"): links, ("POST", "links"): links, ("GET", "update"): update, ("POST", "update"): update,
}
