"""Öffnungszeiten von Ladesäulen.

Drei Quellen: die Angabe zur Säule (rund um die Uhr oder Zeiten je Wochentag), der Text aus OpenStreetMap und
bei Supermärkten die übliche Ladenzeit. Lidl schaltet laut eigener Auskunft außerhalb der Öffnungszeiten ab, auch wenn
die Daten „24/7“ sagen. In der Praxis laufen dort trotzdem viele Säulen weiter, deshalb gilt das als „vielleicht“.
"""

import datetime as dt
import re
from zoneinfo import ZoneInfo

TZ = ZoneInfo("Europe/Berlin")
ALWAYS = "24"
OPEN, MAYBE, SHUT = 2, 1, 0
SHOPS = ("lidl", "kaufland", "aldi")  # laden nur, wenn der Laden offen ist
STRICT = ("lidl",)                    # auch dann, wenn die Daten rund um die Uhr sagen
STORE = (7 * 60, 21 * 60)
DAYS = {"Mo": 0, "Tu": 1, "We": 2, "Th": 3, "Fr": 4, "Sa": 5, "Su": 6}
RANGE = re.compile(r"(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})")


def easter(year):
    a, b, c = year % 19, year // 100, year % 100
    d = (19 * a + b - b // 4 - (b - (b + 8) // 25 + 1) // 3 + 15) % 30
    e = (32 + 2 * (b % 4) + 2 * (c // 4) - d - c % 4) % 7
    f = d + e - 7 * ((a + 11 * d + 22 * e) // 451) + 114
    return dt.date(year, f // 31, f % 31 + 1)


def holiday(day):
    """Feiertage, an denen Läden zu haben. Die regionalen zählen mit, lieber einmal zu vorsichtig."""
    if (day.month, day.day) in ((1, 1), (5, 1), (10, 3), (10, 31), (11, 1), (12, 25), (12, 26)):
        return True
    return (day - easter(day.year)).days in (-2, 1, 39, 50, 60)


def store_hours(day):
    """Übliche Ladenzeit in Minuten, None wenn zu."""
    if day.weekday() == 6 or holiday(day):
        return None
    if (day.month, day.day) in ((12, 24), (12, 31)):
        return STORE[0], (14 if day.day == 24 else 16) * 60
    return STORE


def from_ocpi(times):
    """opening_times aus OCPI: „24“, Liste [Wochentag, von, bis] in Minuten oder None."""
    if not isinstance(times, dict):
        return None
    if times.get("twentyfourseven"):
        return ALWAYS
    out = []
    for r in times.get("regular_hours") or []:
        try:
            a, b = (int(x[:2]) * 60 + int(x[3:5]) for x in (r["period_begin"], r["period_end"]))
            out.append([int(r["weekday"]) - 1, a, b if b > a else 1440])
        except (KeyError, TypeError, ValueError, IndexError):
            return None
    return out or None


def from_osm(text):
    """Die häufigen Formen von opening_hours. Alles andere bleibt unbekannt."""
    text = (text or "").strip()
    if not text:
        return None
    if text.replace(" ", "") in ("24/7", "Mo-Su00:00-24:00", "00:00-24:00"):
        return ALWAYS
    week = {}
    for rule in text.split(";"):
        rule = rule.strip()
        if not rule:
            continue
        m = re.match(r"^((?:(?:Mo|Tu|We|Th|Fr|Sa|Su|PH)(?:\s*-\s*(?:Mo|Tu|We|Th|Fr|Sa|Su))?\s*,?\s*)*)(.*)$", rule)
        days, rest = m.group(1), m.group(2).strip()
        chosen = set()
        for part in filter(None, (p.strip() for p in days.split(","))):
            if part == "PH":
                continue
            ends = [DAYS[x.strip()] for x in part.split("-")]
            chosen |= {ends[0]} if len(ends) == 1 else {d % 7 for d in range(ends[0], ends[1] + (1 if ends[1] >= ends[0] else 8))}
        if not days:
            chosen = set(range(7))
        if not chosen:  # nur Feiertage
            continue
        spans = RANGE.findall(rest)
        if not spans and rest.lower() not in ("off", "closed"):
            return None
        for d in chosen:
            week[d] = [[d, int(a) * 60 + int(b), int(c) * 60 + int(e)] for a, b, c, e in spans]
    out = []
    for d, a, b in (x for d in sorted(week) for x in week[d]):
        out += [[d, a, b]] if b > a else [[d, a, 1440], *([[(d + 1) % 7, 0, b]] if b else [])]  # bis nach Mitternacht
    return out or None


def _clock(minute):
    return f"{minute // 60}" + (f":{minute % 60:02d}" if minute % 60 else "")


def _shop(name):
    low = name.lower()
    return next((s for s in SHOPS if low.startswith(s)), None)


def level(name, times, when, land="DE"):
    """(Stufe, Text) zu einem Zeitpunkt."""
    local = when if isinstance(when, dt.datetime) else dt.datetime.fromtimestamp(when, TZ)
    minute, day = local.hour * 60 + local.minute, local.date()
    shop = _shop(name) if land == "DE" else None
    if isinstance(times, list):
        today = sorted([a, b] for d, a, b in times if d == day.weekday())
        if shop and holiday(day) or not today:
            return SHUT, "heute zu"
        text = "heute " + ", ".join(f"{_clock(a)}–{_clock(b)}" for a, b in today) + " Uhr"
        return (OPEN if any(a <= minute < b for a, b in today) else SHUT), text
    if shop and (times != ALWAYS or shop in STRICT):
        today = store_hours(day)
        if today and today[0] <= minute < today[1]:
            return OPEN, f"zu Ladenzeiten, heute bis etwa {_clock(today[1])} Uhr"
        return MAYBE, "Laden hat zu, Säule evtl. aus"
    return OPEN, "rund um die Uhr" if times == ALWAYS else ""


def during(name, times, start, minutes=30, land="DE"):
    """Schlechteste Stufe während einer Ladung."""
    a, b = level(name, times, start, land), level(name, times, start + minutes * 60, land)
    return a if a[0] <= b[0] else (b[0], b[1] if b[0] == SHUT else "schließt während der Ladung")
