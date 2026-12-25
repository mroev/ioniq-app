"""Fragen an den Sprachassistenten: „Reicht der Akku bis Norddeich?“ Die Sätze dazu stehen in sentences.yaml."""

try:
    import probatio as vol
except ImportError:  # Home Assistant bis Mitte 2026
    import voluptuous as vol

from homeassistant.core import HomeAssistant
from homeassistant.helpers import intent

from .agenda import clock_text, local
from .const import DOMAIN
from .geo import dist
from .desk import Bad
from .planner import PlanError, profile
from .providers import ProviderError


async def async_setup_intents(hass: HomeAssistant) -> None:
    for name, (what, slot, answer) in ANSWERS.items():
        intent.async_register(hass, Question(name, what, slot, answer))


class Question(intent.IntentHandler):
    """Eine Frage, eine Antwort in einem oder zwei Sätzen."""

    def __init__(self, name, what, slot, answer):
        self.intent_type, self.description, self.answer, self._slot = name, what, answer, slot

    @property
    def slot_schema(self):
        return {(vol.Required if self._slot == "ort" else vol.Optional)(self._slot): intent.non_empty_string} if self._slot else None

    async def async_handle(self, intent_obj):
        got = self.async_validate_slots(intent_obj.slots).get(self._slot) if self._slot else None
        entries = intent_obj.hass.config_entries.async_loaded_entries(DOMAIN)
        text = await self.answer(entries[0].runtime_data, *([str(got["value"])] if got else [])) if entries else "Die Ioniq App ist gerade ausgeschaltet."
        response = intent_obj.create_response()
        response.response_type = intent.IntentResponseType.QUERY_ANSWER
        response.async_set_speech(text)
        return response


def km(value):
    n = round(value) if value >= 10 else round(value, 1)
    return "einen Kilometer" if n == 1 else f"{str(n).replace('.', ',')} Kilometer"


def spoken(minutes):
    h, m = divmod(minutes, 60)
    parts = (["eine Stunde" if h == 1 else f"{h} Stunden"] if h else []) + (["eine Minute" if m == 1 else f"{m} Minuten"] if m else [])
    return " und ".join(parts) or "keine Zeit"


def charger(row, lead):
    if row is None:
        return "Im Umkreis kenne ich gerade keinen offenen Schnelllader mit sicherem Preis."
    free = f", {row['avail']['free']} von {row['avail']['total']} Ladepunkten sind frei" if row["avail"] and row["avail"]["free"] else ""
    return f"{lead} bei {row['name']} für {row['ct']:.0f} Cent, {km(row['km'])} entfernt{free}. Bis 80 Prozent sind das rund {row['eur']:.0f} Euro und {row['min']} Minuten."


async def cheap(hub):
    return charger(hub.chargers.cheapest(), "Am günstigsten lädst du")


async def best(hub):
    return charger(hub.chargers.best(), "Am besten lädst du gerade")


async def battery(hub):
    car = hub.car.state or {}
    if car.get("soc") is None:
        return "Vom Auto kommt gerade kein Akkustand."
    use = hub.car.consumption()
    return f"Der Akku steht bei {car['soc']:.0f} Prozent{' und lädt' if car.get('charging') else ''}. Das reicht für rund {use['range_mixed']} Kilometer, auf der Autobahn für {use['range_motorway']}."


async def leave(hub):
    row = hub.agenda.next()
    if row is None:
        return "In den nächsten zwei Tagen steht kein Termin mit Ort im Kalender."
    days = (local(row["leave"]).date() - local(hub.agenda.clock()).date()).days
    when = {0: "", 1: "Morgen "}.get(days, "Übermorgen ")
    text = f"{when}um {clock_text(row['leave'])} Uhr. {row['title']} ist um {clock_text(row['start'])} Uhr, die Fahrt dauert {spoken(row['min'])}."
    text = text[0].upper() + text[1:]
    if row["charge_min"]:
        return text + " Du musst unterwegs laden."
    return text + (f" Du kommst mit {row['soc1']} Prozent an." if row["soc1"] is not None else "")


async def driven(hub, zeitraum="heute"):
    value, when = {"woche": (hub.journal.week(), "diese Woche"), "monat": (hub.journal.month(), "diesen Monat")}.get(zeitraum, (hub.journal.today(), "heute"))
    return f"Du bist {when} {km(value)} gefahren." if value else f"Du bist {when} noch nicht gefahren."


def where(hub):
    """Akkustand und Standort des Autos oder ein Satz, warum es nicht geht."""
    car = hub.car.state or {}
    if car.get("soc") is None:
        return None, "Vom Auto kommt gerade kein Akkustand."
    start = {"lat": car["lat"], "lon": car["lon"]} if car.get("lat") is not None else hub.chargers.here()
    return (start, None) if start else (None, "Ich weiß gerade nicht, wo das Auto steht.")


async def plan(hub, ort, back=False):
    start, problem = where(hub)
    if problem:
        return problem
    home = hub.car.zone_home()
    try:
        spot = await hub.agenda.find(ort, home, (start["lat"], start["lon"]))
        if spot is None:
            return f"{ort} habe ich nicht gefunden."
        ask = {"from": {"lat": start["lat"], "lon": start["lon"], "name": "Mein Standort"}, "to": {"lat": spot["lat"], "lon": spot["lon"], "name": spot["name"].split(",")[0]}, "soc": hub.car.state["soc"]}
        got = await hub.desk.plan(ask | ({"back": 120} if back else {}))
    except (Bad, PlanError, ProviderError) as e:
        return f"{e}."
    name, stops, minutes = ask["to"]["name"], got["stops"], round(got["total_min"])
    if not stops:
        text = f"{name}{' hin und zurück' if back else ''}: {spoken(minutes)} ohne Laden, Ankunft um {clock_text(got['eta'])} Uhr mit {got['arrival_soc']:.0f} Prozent."
    else:
        first = stops[0]
        more = f" und {len(stops) - 1} weiteren Stopp{'s' if len(stops) > 2 else ''}" if len(stops) > 1 else ""
        text = f"{name}{' hin und zurück' if back else ''}: {spoken(minutes)} mit Laden bei {first['name']}{more}, zusammen {got['charge_min']:.0f} Minuten für rund {got['cost']:.0f} Euro. Ankunft um {clock_text(got['eta'])} Uhr mit {got['arrival_soc']:.0f} Prozent."
    if await hub.trip.push(f"Route nach {name}", text.split(": ", 1)[1], tag="plan", path=f"/ioniq-app#route/{got['id']}", icon="mdi:map-marker-path"):
        text += " Der Plan liegt auf deinem Handy."
    return text


async def plan_back(hub, ort):
    return await plan(hub, ort, True)


async def reach(hub, ort):
    start, problem = where(hub)
    if problem:
        return problem
    car, home = hub.car.state or {}, hub.car.zone_home()
    a = (start["lat"], start["lon"])
    try:
        spot = await hub.agenda.find(ort, home, a)
        if spot is None:
            return f"{ort} habe ich nicht gefunden."
        b = (spot["lat"], spot["lon"])
        if dist(a, b) < 500:
            return "Da steht das Auto schon."
        route = await hub.providers.route([a, b], hub.store.settings["plan"]["cruise_kmh"])
        weather = await hub.providers.weather([a, b])
    except ProviderError:
        return "Die Strecke lässt sich gerade nicht berechnen."
    veh = hub.planner.vehicle()
    left, reserve = car["soc"] - profile(route, veh, weather)[-1] / veh.cap * 100, hub.store.settings["plan"]["arrival_soc"]
    way = f"bis {spot['name'].split(',')[0]} sind es {km(route.metres / 1000)}"
    if left >= reserve:
        return f"Ja, {way}. Du kommst mit rund {left:.0f} Prozent an."
    if left >= 4:
        return f"Knapp, {way} und es bleiben nur rund {left:.0f} Prozent. Lade vorher noch etwas."
    return f"Nein, {way} und {car['soc']:.0f} Prozent reichen dafür nicht. Die Ladestopps plant dir die Ioniq App."


# Name: (Beschreibung für Assistenten mit Sprachmodell, Angabe in der Frage, Antwort)
ANSWERS = {
    "IoniqCheapCharger": ("Nennt die günstigste offene Schnellladesäule in der Nähe des Nutzers mit Preis und Entfernung", None, cheap),
    "IoniqBestCharger": ("Nennt die beste Schnellladesäule in der Nähe aus Preis, Weg und Ladezeit", None, best),
    "IoniqReach": ("Sagt, ob der Akku des Elektroautos bis zu einem Ort reicht und mit wie viel Prozent es ankommt", "ort", reach),
    "IoniqPlan": ("Plant die Route mit Ladestopps vom Standort des Autos zu einem Ort und schickt sie aufs Handy", "ort", plan),
    "IoniqPlanBack": ("Plant die Route mit Ladestopps zu einem Ort und wieder zurück und schickt sie aufs Handy", "ort", plan_back),
    "IoniqLeave": ("Sagt, wann der Nutzer zum nächsten Termin mit Ort losfahren muss", None, leave),
    "IoniqBattery": ("Nennt Akkustand und Reichweite des Elektroautos", None, battery),
    "IoniqDriven": ("Nennt die gefahrenen Kilometer: heute, woche oder monat", "zeitraum", driven),
}
