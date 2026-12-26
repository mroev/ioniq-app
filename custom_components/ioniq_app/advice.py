"""Ratgeber zu einem fertigen Plan: welches Tempo, wann losfahren, wie voll starten, lohnt ein Abo.

Gerechnet wird mit denselben Säulen und derselben Suche wie im Plan, aber ohne für jede Möglichkeit die Strecke neu zu holen.
Der Unterschied zum echten Plan wird einmal gemessen und überall abgezogen."""

import asyncio
import copy
import datetime as dt
import math
import time
from bisect import bisect_left
from dataclasses import replace

from . import energy, hours
from .conditions import profile
from .planner import CORRIDOR_M, WEIGHT, Job, PlanError, starts
from .search import thin

SPEEDS = (90, 100, 110, 120, 130, 140)
# Tarife mit Grundgebühr an eigenen Säulen in Deutschland: Betreiber, Name, € im Monat, ((bis kW, ct je kWh), …), gültig ab, gültig bis. Stand 24.12.2026
CLUBS = (
    ("EnBW", "EnBW mobility+ M", 5.99, ((999, 44),), "", ""),
    ("EnBW", "EnBW mobility+ L", 11.99, ((999, 37),), "", ""),
    ("IONITY", "IONITY Motion", 5.99, ((999, 51),), "", ""),
    ("IONITY", "IONITY Power", 11.99, ((999, 41),), "", ""),
    ("Fastned", "Fastned Gold", 5.99, ((999, 49),), "", "2027-01-31"),
    ("Fastned", "Fastned Gold", 11.99, ((999, 49),), "2027-02-01", ""),
    ("Aral pulse", "Aral pulse Extra", 2.99, ((50, 46), (999, 54)), "", ""),
)
HOURS_AHEAD = 9


def rough(planner, job, nodes, key):
    """Ein Plan ohne neue Strecke: (Minuten, Kosten, Halte, Ankunft) oder None."""
    places = sorted([*nodes, *job.halts], key=lambda n: n["s"])
    for safety in (1.0, 1.05):
        ready = planner._prepare(places, job, key, job.late, safety)
        _, picked, relaxed = planner._search(ready, job, safety)
        if picked is None or relaxed:
            return None
        chosen = [(places[i], depart, None if fill is None else places[i]["avail"][fill]) for i, _, depart, fill in picked]
        ends, cum = [], job.route.cum
        for n, _, _ in chosen:
            ends.append(min(max(bisect_left(cum, n["s"]), (ends[-1] if ends else 0) + 1), len(cum) - 1))
        fit = planner._fit(job, chosen, replace(job.route, legs=[*ends, len(cum) - 1]), relaxed, kwh=job.kwh)
        if fit:
            stops = [n for n, _, _ in chosen if not n.get("halt")]
            return {"min": fit.plain + sum(2 * n["t"] + planner._guessed(n, job.late) for n in stops), "eur": fit.cost, "stops": len(stops), "soc": fit.halts[-1].soc1 if fit.halts else job.wish.soc}
    return None


def variant(job, **change):
    """Dieselbe Strecke unter anderen Umständen."""
    keep = {"halts": job.halts, "late": job.late}
    return Job(change.get("wish", job.wish), change.get("route", job.route), job.around, change.get("kwh", job.kwh), job.veh, change.get("settings", job.settings), job.kind, **keep)


def tempo(planner, job, nodes, key, shift, dearer):
    """Wie Zeit, Kosten und Stopps vom Reisetempo abhängen. shift, dearer: Minuten und Euro, um die der echte Plan neben der Schätzung liegt."""
    out, speeds = [], sorted({*SPEEDS, int(job.route.cruise or job.wish.cruise)})
    for v in speeds:
        route = job.route.paced(v)
        if route is job.route and v != (job.route.cruise or job.wish.cruise):
            return []  # der Dienst nennt kein Tempo je Abschnitt
        one = variant(job, route=route, kwh=job.kwh if route is job.route else profile(route, job.veh, job.around, starts=starts(job.wish, route)))
        free = planner._enough(one)
        got = {"min": route.secs[-1] / 60, "eur": 0.0, "stops": 0} if free else rough(planner, one, nodes, key)
        if got:
            out.append({"kmh": v, "min": round(got["min"] + (0 if free else shift), 1), "eur": round(max(0.0, got["eur"] + (dearer if got["stops"] else 0)), 2), "stops": got["stops"], "per100": round(one.kwh[-1] / route.metres * 1e5, 1)})
    if len(out) < 2 or max(r["min"] for r in out) - min(r["min"] for r in out) < 1.5:
        return []  # kaum Autobahn: Das Tempo ändert nichts
    # Schneller lohnt nur, solange es wirklich früher ankommt
    best = min(out, key=lambda r: r["min"] + WEIGHT[key] * r["eur"])
    fast = min(out, key=lambda r: (r["min"], r["kmh"]))
    for r in out:
        r["tag"] = "best" if r is best else "fast" if r is fast else ""
    return out


def fuller(planner, job, nodes, key, shift, home_ct):
    """Was ein vollerer Akku beim Start spart. home_ct: Strompreis dort, wo das Auto jetzt steht."""
    soc, cap = job.wish.soc, job.veh.cap
    # So voll reicht es ohne Stopp, auch an jedem Zwischenziel
    free = 0.4 + max([job.used(job.route.metres) + job.wish.arrival] + [job.used(s) + job.p["min_stop_soc"] for s in job.marks])
    now = rough(planner, job, nodes, key)
    if now is None or not now["stops"]:
        return None
    rows = []
    for goal in [*range(int(soc) // 5 * 5 + 5, 100, 5), 100] + ([math.ceil(free)] if soc < free <= 100 else []):
        got = rough(planner, variant(job, wish=replace(job.wish, soc=float(goal))), nodes, key) if goal < free else {"min": job.route.secs[-1] / 60, "eur": 0.0, "stops": 0}
        if got:
            paid = (goal - soc) / 100 * cap / energy.AC_LOSS * home_ct / 100
            rows.append({"to": goal, "min": round(now["min"] + shift - got["min"] - (shift if got["stops"] else 0)), "eur": round(now["eur"] - got["eur"] - paid, 2), "stops": now["stops"] - got["stops"], "paid": round(paid, 2),
                         "takes": round(energy.charge_minutes(job.veh, job.veh.ac_kw, soc, goal, ac=True))})
    good = [r for r in rows if r["min"] >= 6 or r["eur"] >= 1]
    # Der kleinste Akkustand, der fast alles bringt
    top = max((r["min"] + 3.5 * r["eur"] for r in good), default=0)
    best = min((r for r in good if r["min"] + 3.5 * r["eur"] >= 0.85 * top), key=lambda r: r["to"], default=None)
    return {"free": math.ceil(free) if free <= 100 else None, "tip": best} if best or free <= 100 else None


def clubs(planner, job, nodes, key):
    """Ob sich ein Tarif mit Grundgebühr schon auf dieser Fahrt lohnt."""
    now, out = rough(planner, job, nodes, key), []
    if now is None or now["eur"] < 3:
        return []
    day = dt.datetime.fromtimestamp(job.wish.now, hours.TZ).date().isoformat()
    for match, label, fee, steps, a, b in CLUBS:
        if not a <= day <= (b or "9999"):
            continue
        mine = [n for n in nodes if match.lower() in n["name"].lower() and (n.get("land") or "DE") == "DE"]
        if not mine:
            continue
        settings = copy.deepcopy(job.settings)
        settings["tariffs"] = [t for t in settings["tariffs"] if t["match"].lower() not in match.lower()]
        ids = {n["key"] for n in mine}
        cheaper = [n | {"offer": {"ct": float(next(ct for kw, ct in steps if n["kw"] <= kw)), "lo": None, "start": 0.0, "time": [], "how": label, "kind": "own", "sure": True, "spot": None}, "fixed": True} if n["key"] in ids else n for n in nodes]
        got = rough(planner, variant(job, settings=settings), cheaper, key)
        if got and now["eur"] - got["eur"] >= 1:
            saves = now["eur"] - got["eur"]
            out.append({"name": label, "fee": fee, "ct": steps[-1][1], "saves": round(saves, 2), "trips": max(1, math.ceil(fee / saves - 0.02)), "min": round(got["min"] - now["min"])})
    return sorted(out, key=lambda c: c["fee"] - c["saves"])[:2]


async def departures(planner, job, found, key, shift, plain):
    """Dieselbe Fahrt zu anderen Zeiten: Verkehr, Preise und Öffnungszeiten."""
    wish, p = job.wish, job.p
    first = wish.now
    whole = (int(first) // 3600 + 1) * 3600
    times = [first] + [t for t in (whole + 3600 * k for k in range(HOURS_AHEAD)) if t - first > 900]
    times = [t for t in times if t == first or 5 <= dt.datetime.fromtimestamp(t, hours.TZ).hour <= 22]
    got = await planner.providers.travel(wish.points, wish.cruise, times)
    if not got or got[0] is None:
        return []
    sites = [{k: v for k, v in n.items() if k not in ("offer", "base", "score")} for n in found.spots] if found else []

    def one(t, secs):
        moved = variant(job, wish=replace(wish, now=t))
        cost, charge, stops = 0.0, plain - job.route.secs[-1] / 60, 0
        if found:
            spots = planner._spots(moved, sites, CORRIDOR_M, p["min_power_kw"], wish.only)
            nodes = thin([n for n in spots if not n["why"] or n["pinned"]], job.route.metres, WEIGHT)
            r = rough(planner, moved, nodes, key)
            if r is None:
                return None
            cost, charge, stops = r["eur"], r["min"] + shift - job.route.secs[-1] / 60, r["stops"]
        drive = job.route.secs[-1] / 60 * secs[0] / got[0][0]
        return {"t": int(t), "min": round(drive + charge, 1), "delay": round(secs[1] / 60), "eur": round(cost, 2), "stops": stops, "eta": int(t + (drive + charge + sum(v["stay"] for v in wish.via)) * 60)}

    rows = [r for r in await asyncio.to_thread(lambda: [one(t, s) for t, s in zip(times, got) if s]) if r]
    if len(rows) < 3 or max(r["min"] for r in rows) - min(r["min"] for r in rows) < 4 and max(r["eur"] for r in rows) - min(r["eur"] for r in rows) < 1:
        return []
    min(rows, key=lambda r: r["min"] + WEIGHT[key] * r["eur"])["best"] = True
    return rows


async def proven(planner, job, fit, tip):
    """Den Tipp zum volleren Start einmal richtig durchplanen, damit genau das herauskommt, was dransteht."""
    w = job.wish
    try:
        got = await planner.plan(w.start, w.dest, tip["to"], via=w.via, arrival_soc=job.asked or w.arrival, exclude=w.exclude, only=w.only, extra=w.extra, now=w.now, strategy=w.strategy, cruise=w.cruise, load=w.load, avoid=w.avoid, pause=w.pause, cold=w.cold)
    except PlanError:
        return None
    stops = sum(not h.node.get("halt") for h in fit.halts)
    tip |= {"min": round(fit.plain - got["total_min"]), "eur": round(fit.cost - got["cost"] - tip["paid"], 2), "stops": stops - len(got["stops"])}
    return tip if tip["min"] >= 5 or tip["eur"] >= 1 else None


async def advise(planner, plan_id, home_ct=None):
    """Alle Tipps zu einem Plan. home_ct: Strompreis zu Hause, wenn die Fahrt dort beginnt."""
    if plan_id not in planner.memo:
        raise PlanError("Der Plan ist abgelaufen. Bitte neu berechnen")
    fit, found = planner.memo[plan_id]
    job, key = fit.job, fit.job.wish.strategy
    nodes = fit.nodes or (found.nodes if found else [])

    def local():
        base = rough(planner, job, nodes, key) if nodes else None
        shift = fit.plain - base["min"] if base else 0.0
        soon, dearer = job.wish.now, fit.cost - base["eur"] if base and base["stops"] else 0.0
        out = {"tempo": tempo(planner, job, nodes, key, shift, dearer), "clubs": clubs(planner, job, nodes, key) if nodes else [], "start": None}
        if home_ct is not None and nodes:
            out["start"] = fuller(planner, job, nodes, key, shift, home_ct)
            if out["start"] and out["start"]["tip"] and soon - time.time() > 600:
                tip = out["start"]["tip"]
                tip["in_time"] = tip["takes"] * 60 <= soon - time.time()
        return out, shift

    out, shift = await asyncio.to_thread(local)
    if out["start"] and out["start"]["tip"]:
        out["start"]["tip"] = await proven(planner, job, fit, out["start"]["tip"])
    out["depart"] = await departures(planner, job, found, key, shift, fit.plain)
    return out
