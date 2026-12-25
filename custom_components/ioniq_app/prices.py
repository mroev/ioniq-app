"""Was eine Ladung an einer Säule kostet.

Es zählt der günstigste Weg ohne Grundgebühr: der eigene Preis aus den Einstellungen, sonst der App-Tarif des Betreibers,
sonst der Preis direkt an der Säule. Sind mehrere Preise möglich und der richtige nicht erkennbar, zählt der höhere.
"""

import datetime as dt
import re
from zoneinfo import ZoneInfo

TZ = ZoneInfo("Europe/Berlin")
AS_OF = "2026-12-24"
# Betreiber, App oder Karte, ((bis kW, ct/kWh), …), gültig ab, gültig bis. Deutschland, ohne Grundgebühr. Meist die App des Betreibers,
# bei IONITY, JET, Vattenfall und EDEKA ist die Karte von MAINGAU günstiger.
CATALOG = (
    ("EnBW", "EnBW mobility+ S", ((999, 54),), "", ""),
    ("EWE Go HOCHTIEF", "EWE-Go-App", ((999, 62),), "", ""),
    ("EWE Go", "EWE-Go-App", ((999, 52),), "", ""),
    ("Lidl", "Lidl Plus", ((22, 29), (999, 27)), "", "2026-12-31"),
    ("Lidl", "Lidl Plus", ((22, 27), (149, 42), (999, 45)), "2027-01-01", ""),
    ("Kaufland", "Kaufland-App", ((22, 29), (149, 44), (999, 47)), "", "2026-12-31"),
    ("Kaufland", "Kaufland-App", ((22, 27), (149, 42), (999, 45)), "2027-01-01", ""),
    ("ALDI", "mit Karte", ((22, 29), (149, 44), (999, 47)), "", ""),
    ("Aral pulse", "Aral pulse Klassik", ((22, 47), (50, 52), (999, 62)), "", "2026-12-31"),
    ("Aral pulse", "Aral pulse Klassik", ((22, 44), (50, 49), (999, 59)), "2027-01-01", ""),
    ("Allego", "Allego Smart", ((999, 59),), "", ""),
    ("Fastned", "ohne Vertrag", ((999, 69),), "", ""),
    ("IONITY", "MAINGAU Autostrom", ((22, 52), (999, 59)), "", "2027-01-14"),
    ("IONITY", "MAINGAU Autostrom", ((22, 52), (999, 62)), "2027-01-15", ""),
    ("JET", "MAINGAU Autostrom", ((22, 52), (999, 62)), "", ""),
    ("Vattenfall", "MAINGAU Autostrom", ((22, 52), (999, 62)), "", ""),
    ("EDEKA", "MAINGAU Autostrom", ((22, 52), (999, 62)), "", ""),
)
TYPICAL_KWH, TYPICAL_MIN = 25.0, 30.0
LEAST = 0.05  # € je kWh, darunter ist es ein Platzhalter


def _match(needle, name):
    return re.search(r"(?<!\w)" + re.escape(needle.lower()) + r"(?!\w)", name) is not None


def catalog(day):
    """Die eingebauten App-Preise, die am Tag gelten."""
    return [{"match": m, "label": label, "steps": [list(s) for s in steps], "from": a, "to": b}
            for m, label, steps, a, b in CATALOG if a <= day <= (b or "9999")]


def app_price(name, kw, day):
    low = name.lower()
    for match, label, steps, a, b in CATALOG:
        if a <= day <= (b or "9999") and _match(match, low):
            return next(ct for limit, ct in steps if kw <= limit), label
    return None


def own_price(settings, name, day):
    low = name.lower()
    for row in settings["tariffs"]:
        if row["match"].lower() in low and row.get("from", "") <= day <= row.get("to", "9999"):
            return row["ct"], row["label"] or "dein Preis"
    return None


# ---------- Preise direkt an der Säule ----------

def _gross(price, included, percent):
    if included is not False or percent is None:
        return float(price)
    return float(price) * (1 + (percent * 100 if percent < 1 else percent) / 100)


def _steps(rows):
    """[(ab Minute, €/h)] so zusammenfassen, dass je Zeitpunkt der passendste Satz gilt."""
    best = {}
    for start, rate in rows:
        best[start] = max(best.get(start, 0.0), rate)
    out, last = [], 0.0
    for start in sorted(best):
        if best[start] != last:
            out.append([round(start / 60, 1), round(best[start], 3)])
            last = best[start]
    return out


def compact_de(tariff):
    """Tarif aus der deutschen Datenbank: {"e": [ct niedrig, ct hoch], "f": Startgebühr €, "t": [[ab Minute, €/h]]}."""
    energy, flat, time = [], 0.0, []
    for element in tariff.get("elements") or []:
        limits = element.get("restrictions") or {}
        for c in element.get("price_components") or []:
            if c.get("price") is None:
                continue
            tax = next((t.get("percentage") for t in c.get("taxes") or [] if t.get("percentage") is not None), 19)
            value = _gross(c["price"], c.get("tax_included"), float(tax))
            if c.get("type") == "ENERGY" and value >= LEAST:
                energy.append(round(value * 100, 2))
            elif c.get("type") == "FLAT":
                flat = max(flat, value)
            elif c.get("type") == "TIME":
                time.append((float(limits.get("min_duration") or 0), value))
    if not energy and not any(r for _, r in time):
        return None
    return {k: v for k, v in {"e": [min(energy or [0]), max(energy or [0])], "f": round(flat, 2), "t": _steps(time)}.items() if v}


WEEK = ("MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY")
GROSS = ("TSL",)  # Tesla meldet Endpreise ohne Angabe zur Steuer


def _minute(text, end=False):
    h, m = int(text[:2]), int(text[3:5])
    return 1440 if end and h == m == 0 else h * 60 + m + (1 if end and m == 59 else 0)


def compact_nl(tariff, day):
    """Tarif aus den Niederlanden. Dort stehen die Preise ohne Steuer, fehlt der Satz, rechnet die App mit 21 % und merkt sich das als unsicher."""
    party = tariff.get("party_id")
    windows, base, flat, time, unsure, seen = [], None, 0.0, [], False, []
    for element in tariff.get("elements") or []:
        r = element.get("restrictions") or {}
        valid = (r.get("start_date") or "")[:10] <= day < (r.get("end_date") or "9999")[:10]
        for c in element.get("price_components") or []:
            price, vat = c.get("price"), c.get("vat")
            if not price:
                continue
            if vat is None and party not in GROSS:
                vat, unsure = 21, True
            value = _gross(price, False, float(vat or 0))
            kind = c.get("type")
            if kind == "ENERGY" and value >= LEAST:
                ct = round(value * 100, 2)
                seen.append(ct)
                if not valid:
                    continue
                if r.get("start_time") and r.get("end_time"):
                    a, b = _minute(r["start_time"]), _minute(r["end_time"], True)
                    days = "".join(str(WEEK.index(d)) for d in r.get("day_of_week") or WEEK if d in WEEK)
                    for lo, hi in ((a, b),) if a < b else ((a, 1440), (0, b)):
                        windows.append([days, lo, hi, ct])
                elif base is None:
                    base = ct
            elif kind == "FLAT" and valid:
                flat = max(flat, value)
            elif kind == "TIME" and valid:
                time.append((float(r.get("min_duration") or 0), value))
    if base is None and windows:
        base = max(w[3] for w in windows)
    if base is None and seen:  # stündliche Preise von einem anderen Tag
        base, unsure = sorted(seen)[len(seen) // 2], True
    if base is None and not time:
        return None
    if windows and all(w[3] == base for w in windows):
        windows = []
    low = min([w[3] for w in windows] + [base or 0])
    return {k: v for k, v in {"e": [low, base or 0], "w": windows, "f": round(flat, 2), "t": _steps(time), "q": int(unsure)}.items() if v}


def spot(t, local):
    """Preis eines Tarifs zu einer Uhrzeit."""
    lo, hi = t.get("e") or (0, 0)
    minute, wd = local.hour * 60 + local.minute, str(local.weekday())
    if t.get("w"):
        hi = lo = next((ct for days, a, b, ct in t["w"] if wd in days and a <= minute < b), hi)
    return {"ct": hi, "lo": lo if hi - lo >= 1 else None, "start": t.get("f", 0.0), "time": t.get("t") or [], "how": "direkt an der Säule", "kind": "spot", "sure": not t.get("q")}


def time_cost(steps, minutes):
    """Kosten nach Zeit. steps: [[ab Minute, €/h]]."""
    total = 0.0
    for i, (start, rate) in enumerate(steps):
        end = steps[i + 1][0] if i + 1 < len(steps) else float("inf")
        total += rate / 60 * max(0.0, min(minutes, end) - start)
    return total


def cost(offer, kwh, minutes):
    return kwh * offer["ct"] / 100 + offer["start"] + time_cost(offer["time"], minutes)


def typical(offer):
    """Vergleichspreis in ct/kWh für einen normalen Stopp, mit Start- und Zeitgebühr."""
    return cost(offer, TYPICAL_KWH, TYPICAL_MIN) / TYPICAL_KWH * 100


def offer(settings, name, kw, when, groups=(), land="DE"):
    """Bester Preis für einen Betreiber. groups: je Ladepunkt-Art die Tarife, die dort gelten können."""
    local = when if isinstance(when, dt.datetime) else dt.datetime.fromtimestamp(when, TZ)
    day = local.date().isoformat()
    rows = []
    own = own_price(settings, name, day)
    app = own or (app_price(name, kw, day) if land == "DE" else None)
    if app:
        rows.append({"ct": app[0], "lo": None, "start": 0.0, "time": [], "how": app[1], "kind": "own" if own else "app", "sure": True})
    direct = []
    for group in groups:
        options = [spot(t, local) for t in group if t]
        if options:
            worst = max(options, key=typical)
            low = min(o["lo"] or o["ct"] for o in options)
            direct.append(worst | {"lo": low if worst["ct"] - low >= 1 else None})
    if direct:
        rows.append(min(direct, key=typical))
    if not rows:
        return {"ct": settings["tariff_default_ct"], "lo": None, "start": 0.0, "time": [], "how": "geschätzt", "kind": "guess", "sure": False, "spot": None}
    best = min(rows, key=lambda o: (typical(o), o["kind"] == "spot"))
    return best | {"spot": round(min(direct, key=typical)["ct"], 1) if direct and best["kind"] != "spot" else None}


def fee_text(offer_):
    """Zusätze zum Preis je kWh in Worten."""
    out = []
    if offer_["start"] >= 0.05:
        out.append(f"{offer_['start']:.2f} € je Start".replace(".", ","))
    for start, rate in offer_["time"]:
        if rate:
            per = rate / 60 * 100
            out.append((f"ab {start:.0f} min " if start else "dazu ") + f"{per:.0f} ct je Minute")
            break
    return ", ".join(out)
