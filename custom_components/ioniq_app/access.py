"""Wer in Home Assistant was sehen darf.

Ein normaler Benutzer sieht in Home Assistant alles. Rechte bis zur einzelnen Entität gibt es zwar, aber keine Seite, um sie einzustellen.
Hier bekommt jeder eingeschränkte Benutzer eine eigene Gruppe, die nur nennt, was er sehen soll. Home Assistant speichert sie selbst. Sie
gilt für Zustände, Verlauf, Kalender und Dienste, und zwar auch dann, wenn diese App einmal nicht läuft.

Einige Befehle beantwortet Home Assistant, ohne auf die Rechte zu sehen: Vorlagen, Logbuch, Statistik, Assistent. Davor steht hier ein Tor.
Für alle anderen Benutzer ändert sich nichts.
"""

import logging

from aiohttp import web
from homeassistant.auth.const import GROUP_ID_ADMIN, GROUP_ID_USER
from homeassistant.auth.models import Group
from homeassistant.components import websocket_api
from homeassistant.const import EVENT_COMPONENT_LOADED, EVENT_HOMEASSISTANT_STARTED
from homeassistant.core import callback
from homeassistant.exceptions import Unauthorized
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.event import async_call_later

LOG = logging.getLogger("ioniq.access")
PREFIX = "ioniq_app_"
READ, CONTROL = {"read": True}, {"read": True, "control": True}

# Bereiche und die Integrationen, aus denen ihre Werte kommen
AREAS = {
    "energy": ("Energie", {"fusion_solar_app", "fusion_solar", "huawei_solar", "apsystems_easypower", "apsystems", "vicare", "evcc", "tibber", "solarman", "shelly_em"}),
    "weather": ("Wetter und Unwetter", {"met", "weathercloud", "dwd_weather_warnings", "nina", "sun", "openweathermap", "open_meteo", "dwd", "season"}),
    "fuel": ("Tanken", set()),
}
FUEL_KEYS = ("fuel_home",)  # nur die Preise um das Zuhause, die anderen folgen dem Handy des Besitzers
DOMAINS = {"todo", "input_select", "input_boolean", "shopping_list"}  # mehr Dienste braucht eine Seite zum Ansehen nicht
HELPERS = ("input_select.", "input_boolean.", "automation.")  # Schalter, die ein Benutzer für sich bedienen darf
STATES = "read"


def entry_of(raw):
    """Einstellungen eines Benutzers prüfen und ergänzen."""
    raw = raw if isinstance(raw, dict) else {}
    names = lambda key, start: sorted({str(x)[:120] for x in raw.get(key) or [] if isinstance(x, str) and x.startswith(start)})[:60]
    boards = list(dict.fromkeys(str(x)[:60] for x in raw.get("boards") or [] if isinstance(x, str) and x))[:12]  # das erste ist die Startseite
    return {"areas": [a for a in AREAS if a in (raw.get("areas") or [])], "lists": names("lists", "todo."), "calendars": names("calendars", "calendar."),
            "helpers": [x for x in names("helpers", "") if x.startswith(HELPERS)], "more": [x for x in names("more", "") if "." in x], "boards": boards} | ({"applied": True} if raw.get("applied") else {})


def may(user, ids):
    ids = [ids] if isinstance(ids, str) else ids
    return bool(ids) and all(user.permissions.check_entity(x, STATES) for x in ids)


def templates(node, out=None):
    """Alle Vorlagen aus einer Dashboard-Einstellung."""
    out = set() if out is None else out
    if isinstance(node, str):
        if "{{" in node or "{%" in node:
            out.add(node)
    elif isinstance(node, dict):
        for value in node.values():
            templates(value, out)
    elif isinstance(node, list):
        for value in node:
            templates(value, out)
    return out


# Was ein Befehl für eingeschränkte Benutzer darf: (Tor, Verbindung, Nachricht) -> erlaubt
def never(_gate, _conn, _msg):
    return False


def entity(_gate, conn, msg):
    return may(conn.user, msg.get("entity_id"))


def statistic(_gate, conn, msg):
    return may(conn.user, msg.get("statistic_ids") or msg.get("statistic_id"))


def logbook(_gate, conn, msg):
    return not msg.get("device_ids") and may(conn.user, msg.get("entity_ids"))


def template(gate, conn, msg):
    """Nur Vorlagen, die der Besitzer selbst auf eine der freigegebenen Seiten geschrieben hat."""
    return any(msg.get("template") in gate.pages.get(p, ()) for p in gate.boards(conn.user))


def service(_gate, _conn, msg):
    return serves(msg.get("domain"), msg.get("service"))


def serves(domain, name):
    """Erlaubte Dienste. Ob die Entität dazu freigegeben ist, prüft Home Assistant selbst."""
    return domain in DOMAINS or (domain, name) == ("homeassistant", "toggle")


def dashboard(gate, conn, msg):
    return msg.get("url_path") in gate.boards(conn.user)


CHECKS = {
    "render_template": template, "call_service": service, "lovelace/config": dashboard,
    "logbook/get_events": logbook, "logbook/event_stream": logbook,
    "recorder/statistics_during_period": statistic, "recorder/statistic_during_period": statistic, "recorder/get_statistics_metadata": statistic,
    **dict.fromkeys(("todo/item/list", "todo/item/subscribe", "todo/item/move", "media_player/browse_media", "media_player/search_media", "camera/stream", "camera/capabilities",
                     "camera/webrtc/offer", "camera/webrtc/get_client_config", "weather/subscribe_forecast"), entity),
    **dict.fromkeys(("recorder/list_statistic_ids", "recorder/validate_statistics", "recorder/update_statistics_issues", "energy/fossil_energy_consumption", "conversation/process", "conversation/prepare",
                     "conversation/agent/homeassistant/debug", "assist_pipeline/run", "subscribe_condition", "config_entries/get", "config_entries/subscribe", "person/list", "person/subscribe",
                     "zone/list", "zone/subscribe", "search/related", "system_health/info", "media_source/browse_media", "media_source/resolve_media", "media_source/search_media", "image/list", "image/subscribe",
                     "input_text/list", "input_text/subscribe"), never),
}
QUIET = ("persistent_notification/get", "persistent_notification/subscribe")  # antworten leer, damit die Glocke nicht hängt
THINNED = ("get_panels", "lovelace/dashboards/list")  # antworten nur mit den freigegebenen Seiten
CLOSED = ("/api/logbook", "/api/conversation/", "/api/intent/", "/api/mcp", "/mcp_server/", "/api/template", "/api/stream", "/api/events")


class Sieve:
    """Verbindung, die aus einer Antwort nur das Freigegebene weiterreicht."""

    def __init__(self, conn, keep):
        self._conn, self._keep = conn, keep

    def __getattr__(self, name):
        return getattr(self._conn, name)

    def _thin(self, result):
        if isinstance(result, dict):
            return {k: v for k, v in result.items() if k in self._keep}
        return [x for x in result if x.get("url_path") in self._keep]

    def send_message(self, message):
        self._conn.send_message(message | {"result": self._thin(message["result"])})

    def send_result(self, msg_id, result=None):
        self._conn.send_result(msg_id, self._thin(result))


class Access:
    def __init__(self, hass, store):
        self.hass, self.store = hass, store
        self.limits = {k: entry_of(v) for k, v in (store.get("access") or {}).items()}
        self.pages = {}  # freigegebene Dashboards und die Vorlagen darauf
        self.trouble = ""
        self._later = None

    @property
    def active(self):
        return bool(self.limits)

    def limited(self, user):
        return user is not None and user.id in self.limits and not user.is_admin

    def boards(self, user):
        return self.limits.get(user.id, {}).get("boards", ())

    def sidebar(self, user):
        """Was in der Seitenleiste steht: die eigenen Seiten, dazu Kalender und Listen, wenn es etwas zu sehen gibt."""
        wish = self.limits[user.id]
        return {*wish["boards"], "profile", "notfound", "_my_redirect", *(["calendar"] if wish["calendars"] else ()), *(["todo"] if wish["lists"] else ())}

    # ---------- Start und Lauf ----------

    @callback
    def start(self, entry):
        bus = self.hass.bus
        for event in ("user_updated", "user_removed", er.EVENT_ENTITY_REGISTRY_UPDATED, "lovelace_updated"):
            entry.async_on_unload(bus.async_listen(event, self._soon))
        entry.async_on_unload(bus.async_listen(EVENT_COMPONENT_LOADED, lambda _e: self._gate()))
        entry.async_on_unload(bus.async_listen_once(EVENT_HOMEASSISTANT_STARTED, self._soon))
        entry.async_on_unload(self._open)

    @callback
    def _soon(self, event=None):
        """Änderungen kommen oft im Dutzend, einmal kurz danach genügt."""
        if not self.active or self._later or event is not None and event.event_type == er.EVENT_ENTITY_REGISTRY_UPDATED and event.data.get("action") == "update" and "entity_id" not in (event.data.get("changes") or {}):
            return

        async def run(_now):
            self._later = None
            await self.apply()

        self._later = async_call_later(self.hass, 2, run)

    async def apply(self):
        """Gruppen und Tor auf den Stand der Einstellungen bringen. Rückgabe: ob alles geklappt hat."""
        self.trouble = ""
        if not self.active:
            return True
        try:
            await self._groups()
        except (AttributeError, KeyError, TypeError, ValueError) as err:  # Innenleben von Home Assistant hat sich geändert
            LOG.exception("Rechte lassen sich nicht setzen")
            self.trouble = f"Home Assistant nimmt die Rechte nicht an ({type(err).__name__}). Es gilt der letzte Stand"
        await self._look()
        self._gate()
        return not self.trouble

    async def _groups(self):
        auth, store = self.hass.auth, self.hass.auth._store  # noqa: SLF001 - für Gruppen gibt es keinen öffentlichen Weg
        changed = False
        for uid, wish in list(self.limits.items()):
            user = await auth.async_get_user(uid)
            if user is None or user.is_owner:
                self.limits.pop(uid)
                self._save()
                continue
            gid, policy = PREFIX + uid, {"entities": {"entity_ids": self.entities(user, wish)}}
            group = store._groups.get(gid)  # noqa: SLF001
            if group is None:
                group = store._groups[gid] = Group(id=gid, name=f"Ioniq App: {user.name}", policy=policy)  # noqa: SLF001
                changed = True
            elif group.policy != policy:
                group.policy, changed = policy, True
                user.invalidate_cache()
            have = [g.id for g in user.groups]
            if have != [gid]:
                if GROUP_ID_ADMIN in have and wish.get("applied"):  # der Besitzer hat ihn in Home Assistant wieder zum Verwalter gemacht
                    LOG.warning("%s ist jetzt Verwalter und sieht wieder alles", user.name)
                    self.limits.pop(uid)
                    self._save()
                    continue
                await auth.async_update_user(user, group_ids=[gid])
            if not wish.get("applied"):
                wish["applied"] = True
                self._save()
        if changed:
            store._async_schedule_save()  # noqa: SLF001

    def entities(self, user, wish):
        """Was dieser Benutzer lesen und bedienen darf."""
        out = {"zone.home": READ, "sun.sun": READ}
        platforms = set().union(*(AREAS[a][1] for a in wish["areas"]))
        for e in er.async_get(self.hass).entities.values():
            if e.platform in platforms or "fuel" in wish["areas"] and e.platform == "ioniq_app" and any(k in e.unique_id for k in FUEL_KEYS):
                out[e.entity_id] = READ
        if "weather" in wish["areas"]:
            out |= dict.fromkeys(self.hass.states.async_entity_ids("weather"), READ)
        for person in self.hass.states.async_all("person"):
            if person.attributes.get("user_id") == user.id:  # sich selbst sieht jeder
                out[person.entity_id] = READ
        out |= dict.fromkeys(wish["calendars"], READ) | dict.fromkeys(wish["more"], READ)
        out |= dict.fromkeys(wish["lists"] + wish["helpers"], CONTROL)
        return dict(sorted(out.items()))

    # ---------- Einstellen ----------

    def _save(self):
        self.store.put("access", self.limits)

    async def view(self):
        """Alle Benutzer und was sich auswählen lässt."""
        names = lambda domain: sorted(({"id": s.entity_id, "name": (s.name or s.entity_id).strip()} for s in self.hass.states.async_all(domain)), key=lambda x: x["name"].lower())
        users = []
        for u in await self.hass.auth.async_get_users():
            if not u.system_generated:
                wish = self.limits.get(u.id)
                users.append({"id": u.id, "name": u.name, "owner": u.is_owner, "admin": u.is_admin, "active": u.is_active, "local": u.local_only, "limited": self.limited(u),
                              "wish": wish and {k: v for k, v in wish.items() if k != "applied"}, "count": len(self.entities(u, wish)) if wish else None})
        boards = [{"id": path, "name": (d.config or {}).get("title") or path, "admin": bool((d.config or {}).get("require_admin"))} for path, d in self._boards() if path]
        chosen = {x for w in self.limits.values() for x in w["helpers"]}
        switches = names("input_select") + names("input_boolean") + [x for x in names("automation") if x["id"] in chosen]
        return {"users": sorted(users, key=lambda u: (not u["owner"], not u["admin"], (u["name"] or "").lower())), "areas": [{"id": k, "name": v[0]} for k, v in AREAS.items()],
                "lists": names("todo"), "calendars": names("calendar"), "helpers": switches, "boards": boards, "trouble": self.trouble}

    async def limit(self, uid, raw):
        """Einen Benutzer einschränken (raw: Einstellungen) oder wieder freigeben (raw: None)."""
        user = await self.hass.auth.async_get_user(str(uid))
        if user is None or user.system_generated:
            raise ValueError("Diesen Benutzer gibt es nicht")
        if user.is_owner:
            raise ValueError("Der Besitzer sieht immer alles")
        if raw is None:
            if self.limits.pop(user.id, None) is not None:
                self._save()
                await self.hass.auth.async_update_user(user, group_ids=[GROUP_ID_USER])
                self.hass.auth._store._groups.pop(PREFIX + user.id, None)  # noqa: SLF001
            return True
        wish = entry_of(raw)
        self.limits[user.id] = wish
        self._save()
        ok = await self.apply()
        if ok and wish["boards"]:
            await self._start_page(user, wish["boards"][0])
        self.hass.bus.async_fire("panels_updated")  # offene Seiten holen sich die Seitenleiste neu
        return ok

    async def _start_page(self, user, path):
        """Womit Home Assistant bei diesem Benutzer aufgeht."""
        from homeassistant.components.frontend.storage import async_user_store
        store = await async_user_store(self.hass, user.id)
        core = dict(store.data.get("core") or {})
        if core.get("default_panel") != path:
            await store.async_set_item("core", core | {"default_panel": path})

    # ---------- Tor ----------

    def _boards(self):
        data = self.hass.data.get("lovelace")
        return list(getattr(data, "dashboards", {}).items())

    async def _look(self):
        """Welche Vorlagen auf den freigegebenen Dashboards stehen."""
        wanted, pages = {b for w in self.limits.values() for b in w["boards"]}, {}
        for path, board in self._boards():
            if path in wanted:
                try:
                    pages[path] = templates(await board.async_load(False))
                except Exception as err:  # noqa: BLE001 - leeres oder automatisches Dashboard
                    LOG.debug("Dashboard %s: %s", path, err)
        self.pages = pages

    @callback
    def _gate(self):
        """Vor die Befehle ohne eigene Prüfung ein Tor setzen. Neue kommen dazu, sobald ihre Integration geladen ist."""
        if not self.active:
            return
        table = self.hass.data.get(websocket_api.DOMAIN) or {}
        for name in (*CHECKS, *QUIET, *THINNED):
            got = table.get(name)
            if got and not hasattr(got[0], "ioniq_inner"):
                table[name] = (self._guard(name, got[0]), got[1])
        for route in self.hass.http.app.router.routes():
            path = route.resource.canonical if route.resource else ""
            if (path.startswith(CLOSED) or path.startswith("/api/services/")) and not hasattr(route.handler, "ioniq_inner"):
                route._handler = self._door(route.handler, path.startswith("/api/services/"))  # noqa: SLF001

    def _guard(self, name, inner):
        check = CHECKS.get(name)

        @callback
        def guarded(hass, connection, msg):
            if not self.limited(connection.user):
                return inner(hass, connection, msg)
            if name in THINNED:
                return inner(hass, Sieve(connection, self.sidebar(connection.user)), msg)
            if check is None:  # Mitteilungen in Home Assistant gehen nur Verwalter etwas an
                if name.endswith("subscribe"):
                    connection.subscriptions[msg["id"]] = lambda: None
                    connection.send_result(msg["id"])
                    connection.send_message(websocket_api.event_message(msg["id"], {"type": "current", "notifications": {}}))
                else:
                    connection.send_result(msg["id"], [])
                return None
            if not check(self, connection, msg):
                if check is not template:
                    raise Unauthorized
                hass.async_create_task(self._again(inner, connection, msg), "ioniq_app Vorlage prüfen")  # vielleicht ist die Seite gerade erst gespeichert
                return None
            return inner(hass, connection, msg)

        guarded.ioniq_inner = inner
        return guarded

    async def _again(self, inner, connection, msg):
        await self._look()
        if template(self, connection, msg):
            inner(self.hass, connection, msg)
        else:
            connection.send_error(msg["id"], websocket_api.ERR_UNAUTHORIZED, "Unauthorized")

    def _door(self, inner, services):
        async def door(request):
            if self.limited(request.get("hass_user")) and not (services and serves(request.match_info.get("domain"), request.match_info.get("service"))):
                raise web.HTTPForbidden
            return await inner(request)

        door.ioniq_inner = inner
        return door

    @callback
    def _open(self):
        """Beim Entladen alles wieder so, wie es war. Die Gruppen bleiben, sie gelten auch ohne die App."""
        if self._later:
            self._later()
            self._later = None
        table = self.hass.data.get(websocket_api.DOMAIN) or {}
        for name, (handler, schema) in list(table.items()):
            if hasattr(handler, "ioniq_inner"):
                table[name] = (handler.ioniq_inner, schema)
        for route in self.hass.http.app.router.routes():
            if hasattr(route.handler, "ioniq_inner"):
                route._handler = route.handler.ioniq_inner  # noqa: SLF001
