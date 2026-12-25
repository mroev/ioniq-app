"""Wie voll eine Säule zu einer Uhrzeit ist.

Die Betreiber melden nur, was gerade frei ist. Die App merkt sich das je Säule, Wochentag und Stunde und schätzt daraus die Lage bei
der Ankunft. Ist noch nichts gelernt, gilt ein üblicher Tagesverlauf. Kurz vor der Ankunft zählt vor allem die aktuelle Belegung."""

import datetime as dt
import math
from collections import OrderedDict

from . import hours

SCHEMA = """
CREATE TABLE IF NOT EXISTS crowd(site TEXT, slot INTEGER, n REAL, busy REAL, full REAL, down REAL, PRIMARY KEY(site, slot)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS crowd_last(site TEXT PRIMARY KEY, hour INTEGER, used INTEGER) WITHOUT ROWID;
"""
# Annahme für Schnelllader, solange nichts gelernt ist: Anteil belegter Ladepunkte je Stunde
USUAL = (.03, .03, .03, .03, .03, .04, .06, .08, .11, .14, .18, .21, .22, .22, .23, .24, .25, .24, .21, .17, .13, .10, .07, .05)
PRIOR = 4.0      # so viele Beobachtungen wiegt die Annahme auf
MANY = 40.0      # mehr Beobachtungen je Stunde behält die App nicht, damit Neues zählt
FADE_MIN = 40.0  # nach so vielen Minuten zählt die aktuelle Belegung nur noch zu einem Drittel
SESSION = 28.0   # Minuten, die eine Schnellladung im Schnitt dauert
TOGETHER = 0.33  # Ladepunkte füllen sich nicht unabhängig voneinander: an Ferientagen sind alle voll
KNOWN = 6.0      # ab so vielen Beobachtungen um diese Uhrzeit steht die Schätzung in der App


def slot(ts):
    """Stunde der Woche: 0–23 Montag bis Freitag, 24–47 Samstag, 48–71 Sonntag und Feiertag."""
    t = dt.datetime.fromtimestamp(ts, hours.TZ)
    kind = 2 if t.weekday() == 6 or hours.holiday(t.date()) else 1 if t.weekday() == 5 else 0
    return kind * 24 + t.hour


def all_busy(share, count):
    """Wahrscheinlichkeit, dass alle Punkte belegt sind, wenn im Schnitt share belegt ist."""
    if count < 1:
        return 0.0
    share, p = min(0.98, max(0.005, share)), 1.0
    a, b = share / TOGETHER, (1 - share) / TOGETHER
    for i in range(count):
        p *= (a + i) / (a + b + i)
    return p


class Crowd:
    def __init__(self, db):
        self.db = db
        db.executescript(SCHEMA)
        self.memory = OrderedDict()  # Säule: ({Stunde der Woche: (n, belegt, voll, gestört)}, zuletzt benutzt)

    def learn(self, sites, now):
        """Eine Beobachtung je Säule und Stunde. Mehrere Pläne kurz hintereinander zählen nur einmal."""
        hour, where, rows, last = int(now // 3600), slot(now), [], []
        for s in sites:
            if s.get("ac") or s["count"] < 1 or not s["free"] + s["busy"] + s["down"]:
                continue
            seen = self.db.execute("SELECT hour, used FROM crowd_last WHERE site=?", (s["id"],)).fetchone() or (0, 0)
            used = int(now) if s["busy"] else seen[1]
            if seen[0] != hour or used != seen[1]:
                last.append((s["id"], hour, used))
            if seen[0] != hour:
                works = s["count"] - s["down"]
                rows.append((s["id"], where, s["busy"] / works if works else 0.0, float(bool(works) and s["free"] == 0), s["down"] / s["count"]))
            self.memory.pop(s["id"], None)
        if rows:
            self.db.executemany(f"INSERT INTO crowd VALUES(?,?,1,?,?,?) ON CONFLICT(site, slot) DO UPDATE SET busy=busy*min(1.0,{MANY - 1}/n)+excluded.busy, full=full*min(1.0,{MANY - 1}/n)+excluded.full, "
                                f"down=down*min(1.0,{MANY - 1}/n)+excluded.down, n=min(n,{MANY - 1})+1", rows)
        if last:
            self.db.executemany("INSERT OR REPLACE INTO crowd_last VALUES(?,?,?)", last)

    def _known(self, site):
        got = self.memory.get(site)
        if got is None:
            rows = {r[0]: r[1:] for r in self.db.execute("SELECT slot, n, busy, full, down FROM crowd WHERE site=?", (site,))}
            used = self.db.execute("SELECT used FROM crowd_last WHERE site=?", (site,)).fetchone()
            got = self.memory[site] = (rows, used[0] if used else 0)
            self._trim()
        return got

    def _trim(self):
        while len(self.memory) > 6000:
            self.memory.popitem(last=False)

    def load(self, ids):
        """Alles Gelernte zu diesen Säulen auf einmal lesen, bevor ein Nebenfaden damit rechnet."""
        ids = [i for i in dict.fromkeys(ids) if i not in self.memory]
        for k in range(0, len(ids), 400):
            part = ids[k:k + 400]
            marks, rows = ",".join("?" * len(part)), {i: {} for i in part}
            for site, where, *values in self.db.execute(f"SELECT site, slot, n, busy, full, down FROM crowd WHERE site IN ({marks})", part):
                rows[site][where] = tuple(values)
            used = dict(self.db.execute(f"SELECT site, used FROM crowd_last WHERE site IN ({marks})", part).fetchall())
            self.memory.update({i: (rows[i], used.get(i, 0)) for i in part})
        self._trim()

    def _mean(self, site, where):
        """Gewichteter Schnitt um diese Stunde: (Beobachtungen, belegt, voll). Nachbarstunden zählen halb, andere Wochentage ein Viertel."""
        rows, n, busy, full = self._known(site)[0], 0.0, 0.0, 0.0
        kind, hour = divmod(where, 24)
        for day in range(3):
            for step, weight in ((0, 1.0), (-1, 0.5), (1, 0.5)):
                got = rows.get(day * 24 + (hour + step) % 24)
                if got:
                    w = weight * (1.0 if day == kind else 0.25)
                    n, busy, full = n + w * got[0], busy + w * got[1], full + w * got[2]
        return n, busy, full

    def outlook(self, site, when, now):
        """Lage zur Ankunftszeit: {"busy": Anteil, "full": Wahrscheinlichkeit, "free": erwartet freie Punkte, "wait": Minuten im Schnitt, "sure": Schätzung belegt?}"""
        count = max(0, (site.get("count") or 0) - (site.get("down") or 0))
        where = slot(when)
        n, busy, full = self._mean(site["id"], where) if site.get("src") == "open" else (0.0, 0.0, 0.0)
        share = (PRIOR * USUAL[where % 24] + busy) / (PRIOR + n)
        p = (PRIOR * all_busy(share, count) + full) / (PRIOR + n)
        ahead, fresh = abs(when - now) / 60, now - (site.get("st") or 0)
        live = math.exp(-(ahead + fresh / 60) / FADE_MIN) if (site.get("free") or site.get("busy")) and fresh < 1800 else 0.0
        if live:
            current = site["busy"] / max(1, site["free"] + site["busy"])
            share = live * current + (1 - live) * share
            p = live * float(site["free"] == 0) + (1 - live) * p
        return {"busy": round(share, 3), "full": round(p, 3), "free": round(count * (1 - share)), "of": count, "wait": round(p * (SESSION / max(1, count) + 3), 2), "sure": n >= KNOWN or live > 0.45}

    def risk(self, site, when, now):
        """Minuten, die eine volle oder ausgefallene Säule im Schnitt kostet."""
        count = (site.get("count") or 0) - (site.get("down") or 0)
        if count < 1:
            return 2.0  # Anzahl unbekannt
        rows = self._known(site["id"])[0] if site.get("src") == "open" else {}
        n = sum(r[0] for r in rows.values())
        faulty = (0.02 * 20 + sum(r[3] for r in rows.values())) / (20 + n)  # zwei Prozent gelten als üblich
        return self.outlook(site, when, now)["wait"] + 25.0 * faulty ** min(count, 3) + (3.0 if count == 1 else 0.0)

    def day(self, site, when):
        """Verlauf eines Tages für die Anzeige, dazu die letzte Nutzung und der Anteil gestörter Punkte. None, solange zu wenig gelernt ist."""
        rows, used = self._known(site)
        n = sum(r[0] for r in rows.values())
        kind = slot(when) // 24
        bars, own = [], 0
        for hour in range(24):
            seen, busy, _ = self._mean(site, kind * 24 + hour)
            own += seen >= 1
            bars.append(round((busy + USUAL[hour]) / (seen + 1), 3) if seen >= 1 else None)
        return {"bars": bars if own >= 8 else None, "day": ("Montag bis Freitag", "samstags", "sonntags")[kind], "used": used or None, "n": round(n), "down": round(sum(r[3] for r in rows.values()) / n, 3) if n >= 12 else None}
