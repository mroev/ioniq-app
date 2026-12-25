"""Orte aus Links und Koordinaten: Wer einen Standort aus Google Maps oder WhatsApp einfügt, muss nichts abtippen."""

import re
from urllib.parse import parse_qs, unquote_plus, urlsplit

SHORT = ("maps.app.goo.gl", "goo.gl")            # Kurzlinks von Google Maps, der Server fragt nach dem langen
MAPS = re.compile(r"(^|\.)(google\.[a-z.]{2,6}|goo\.gl|maps\.apple\.com|openstreetmap\.org|osm\.org|waze\.com)$")
PAIR = re.compile(r"(-?\d{1,2}[.,]\d{3,})°?\s*[NS]?\s*[,;/ ]\s*(-?\d{1,3}[.,]\d{3,})°?")
PIN = re.compile(r"!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)")
EYE = re.compile(r"/@(-?\d+\.\d+),(-?\d+\.\d+)")
SPOTS = ("destination", "daddr", "q", "query", "ll", "to", "center")


def link(text):
    """Der erste Kartenlink im Text, sonst None."""
    for url in re.findall(r"https?://[^\s<>\"']+", text):
        if MAPS.search((urlsplit(url).hostname or "").lower()):
            return url.rstrip(").,")
    return None


def is_short(url):
    host, path = (urlsplit(url).hostname or "").lower(), urlsplit(url).path
    return host == SHORT[0] or host == SHORT[1] and path.startswith("/maps/")


def _spot(found, name=""):
    lat, lon = (float(x.replace(",", ".")) for x in found.groups()[:2])
    return {"lat": lat, "lon": lon, "name": name[:80]} if -90 <= lat <= 90 and -180 <= lon <= 180 else None


def read(text):
    """{lat, lon, name} für einen Link oder ein Koordinatenpaar, {"name"} wenn nur ein Name drinsteht, None bei normalem Text."""
    text = text.strip()
    if text.lower().startswith("geo:"):
        named = re.search(r"\(([^)]+)\)", unquote_plus(text))
        pairs = [p for p in PAIR.finditer(unquote_plus(text)) if float(p.group(1).replace(",", "."))]
        return _spot(pairs[-1], named.group(1) if named else "") if pairs else None
    url = link(text)
    if not url:
        alone = PAIR.fullmatch(text)
        return _spot(alone) if alone else None
    part = urlsplit(url)
    asked = {k: v[0] for k, v in parse_qs(part.query).items()}
    if "continue" in asked and link(asked["continue"]):  # Umweg über die Einwilligungsseite
        return read(asked["continue"])
    named = re.search(r"/(?:place|search)/([^/@]+)", part.path)
    name = unquote_plus(named.group(1)) if named else ""
    name = "" if PAIR.fullmatch(name) else name
    pins = list(PIN.finditer(url))
    if pins:
        return _spot(pins[-1], name)
    if asked.get("mlat") and asked.get("mlon"):
        return _spot(re.match(r"(.*)\|(.*)", f"{asked['mlat']}|{asked['mlon']}"))
    for key in SPOTS:
        value = asked.get(key, "").removeprefix("ll.").removeprefix("loc:")
        got = PAIR.search(value)
        if got:
            return _spot(got, name or (asked.get("q", "") if key != "q" and not PAIR.search(asked.get("q", "")) else ""))
    got = EYE.search(url) or PAIR.search(unquote_plus(part.path)) or re.search(r"map=\d+/(-?\d+\.\d+)/(-?\d+\.\d+)", part.fragment)
    if got:
        return _spot(got, name)
    name = name or next((asked[k] for k in SPOTS if asked.get(k)), "")
    return {"name": name[:120]} if name else None
