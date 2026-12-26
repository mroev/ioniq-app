"""Verbrauch und Laden des Ioniq 3 mit 42,2-kWh-LFP-Akku.

Fahrwiderstände: cw 0,26, Stirnfläche geschätzt. Der Verbrauch liegt in der Mitte zwischen den Messungen am Kia EV2
(gleicher Akku und Antrieb, Tempo 130: 21,8 kWh/100 km, der Ioniq 3 laut WLTP rund 8 % darunter) und den Angaben der
EV Database (Tempo 110: 17,1 bei 23 °C, 22,2 bei -10 °C). Dazu kommt jedes Losfahren mit ausgekühltem Auto: Innenraum, Akku,
Reifen und Getriebe warm zu bekommen kostet unabhängig von der Strecke. Beides stellt learn.py auf die eigenen Fahrten ein.
Ladekurve: Form vom Kia EV2 Standard Range (evkx.net), gestreckt auf die Herstellerangabe 10-80 % in 29 min
(42 min an einer Säule mit 50 kW).
"""

from dataclasses import dataclass, field
from math import exp

from .geo import interp

# Leistung an der Säule in kW je Akkustand in Prozent.
CURVE = [
    20, 28, 36, 44, 52, 60, 68, 76, 84, 92, 100, 100, 100, 99, 99, 99, 99, 99, 98, 98,
    98, 98, 98, 97, 97, 97, 97, 97, 96, 96, 96, 96, 96, 95, 95, 95, 94, 94, 94, 93,
    92, 92, 92, 91, 90, 90, 90, 89, 88, 88, 88, 87, 86, 86, 86, 85, 76, 68, 59, 50,
    49, 48, 47, 46, 45, 44, 43, 42, 41, 40, 39, 38, 37, 36, 35, 35, 34, 33, 32, 31,
    30, 29, 28, 27, 26, 25, 24, 23, 22, 21, 20, 19, 18, 16, 15, 14, 13, 12, 10, 9, 8,
]
CURVE = [round(p * 0.965, 1) for p in CURVE]
DC_LOSS = 0.94  # vom Zähler der Säule bis in den Akku
AC_LOSS = 0.89
G = 9.81
REGEN = 0.62    # was bergab vom Rad bis zurück in den Akku kommt
WARM_FROM = 75  # kW, darunter lohnt sich kein Vorheizen des Akkus
COOL_H = 0.75   # nach so vielen Stunden im Stand ist das Auto zu zwei Dritteln wieder kalt

# Was außen am Auto hängt: (Luftwiderstand cw·A in m², Gewicht in kg). Zwei Räder auf der Anhängerkupplung kosten bei Tempo 130
# rund 6 bis 14 % mehr, auf dem Dach 25 bis 34 %, eine Dachbox rund 15 % (Messungen von ADAC und auto motor und sport)
LOADS = {"rear": (0.08, 45), "roof": (0.24, 45), "box": (0.12, 60)}

# Bremsen und Anfahren: Zuschlag je Durchschnittstempo.
STOP_GO = ([15, 25, 35, 50, 70, 90, 110], [1.85, 1.65, 1.5, 1.34, 1.15, 1.05, 1.0])


@dataclass
class Vehicle:
    cap: float = 41.0
    mass: float = 1650.0
    cda: float = 0.605
    crr: float = 0.0100
    eta: float = 0.86
    heat_pump: bool = True
    factor: float = 1.0   # gelernt: Verbrauch je Kilometer gegenüber dem Modell
    start: float = 1.0    # gelernt: Aufschlag je Losfahren gegenüber dem Modell
    ac_kw: float = 11.0
    curve: list = field(default_factory=lambda: list(CURVE))

    @classmethod
    def from_settings(cls, car, factor=1.0, load="", start=1.0):
        drag, kilos = LOADS.get(load, (0.0, 0))
        return cls(cap=float(car["usable_kwh"]), mass=float(car["mass_kg"]) + kilos, cda=float(car["cda"]) + drag,
                   heat_pump=bool(car["heat_pump"]), factor=factor, start=start, ac_kw=float(car["ac_kw"]))


def aux_kw(veh, temp):
    """Grundlast plus Heizen oder Kühlen."""
    heat = 0.055 * max(0.0, 18 - temp) + (0.05 * max(0.0, -2 - temp))
    if not veh.heat_pump:
        heat *= 1.7
    return 0.30 + heat + 0.05 * max(0.0, temp - 24)


def segment_kwh(veh, metres, kmh, temp=15.0, headwind=0.0, rain=False, climb=0.0):
    """Energie aus dem Akku für ein Stück Straße. headwind in m/s, positiv = Gegenwind. climb: Höhenmeter, negativ bergab."""
    v = max(kmh, 10.0) / 3.6
    rho = 1.204 * 293.15 / (273.15 + temp)
    air = v + headwind
    aero = 0.5 * rho * veh.cda * air * abs(air)
    crr = veh.crr * (1 + 0.006 * max(-20.0, min(35.0, 20 - temp))) * (1.25 if rain else 1.0)
    wheel = max(0.0, aero + crr * veh.mass * G) * metres / 3.6e6
    work = wheel * interp(STOP_GO[0], STOP_GO[1], kmh) + veh.mass * G * climb / 3.6e6
    # Bergab trägt das Gefälle erst die Fahrt, nur der Überschuss kommt als Strom zurück
    drive = work / veh.eta if work > 0 else work * REGEN
    return (drive + aux_kw(veh, temp) * metres / v / 3.6e6 * 1000) * veh.factor


def start_kwh(temp):
    """Was ein ausgekühltes Auto beim Losfahren einmalig braucht. Bei -7 °C rund 0,9 kWh, bei 10 °C ein Drittel, im Sommer kühlt die Klimaanlage."""
    return 0.12 + 0.02 * max(0.0, 21 - temp) + 0.02 * max(0.0, 5 - temp) + 0.02 * max(0.0, temp - 24)


def cooled(hours):
    """Wie weit das Auto nach so vielen Stunden im Stand ausgekühlt ist: 0 = noch warm von der Fahrt, 1 = ganz."""
    return 1 - exp(-max(0.0, hours) / COOL_H)


def warm_kwh(temp, since_h=None):
    """Strom, um den Akku vor dem Schnellladen auf Temperatur zu bringen. since_h: Stunden seit der letzten Schnellladung."""
    cold = 0.0 if temp >= 20 else interp([-15, -5, 5, 15, 20], [2.2, 1.7, 1.1, 0.4, 0.0], temp)
    return cold * (0.35 if since_h is not None and since_h < 3 else 1.0)


def per100(veh, kmh, temp=15.0, headwind=0.0, rain=False):
    return segment_kwh(veh, 100_000, kmh, temp, headwind, rain)


def mixed_per100(veh, temp):
    """Alltagsmix für die Anzeige der eigenen Reichweite: Stadt, Landstraße, Autobahn."""
    return 0.25 * per100(veh, 35, temp) + 0.45 * per100(veh, 75, temp) + 0.30 * per100(veh, 112, temp)


def battery_factor(temp, preconditioned):
    """Wie viel der Ladekurve ein kalter LFP-Akku schafft."""
    if preconditioned:
        return interp([-15, 0, 10, 20], [0.78, 0.90, 0.97, 1.0], temp)
    return interp([-15, 0, 8, 15, 22], [0.35, 0.55, 0.70, 0.86, 1.0], temp)


def station_limit(kw):
    """Was eine Säule am 400-Volt-Akku wirklich liefert (kleine Säulen hängen am Strom)."""
    if kw <= 25:
        return kw * 0.95
    if kw <= 65:
        return kw * 0.88
    return kw * (0.91 if kw <= 110 else 0.96)


def charge_table(veh, kw, factor=1.0, ac=False):
    """Kumulierte Ladezeit in Minuten je Prozentpunkt, Index = Akkustand."""
    out = [0.0]
    step = veh.cap / 100
    for soc in range(100):
        if ac:
            p = min(kw, veh.ac_kw) * AC_LOSS * (1.0 if soc < 95 else 0.55)
        else:
            p = min(veh.curve[soc] * factor, station_limit(kw)) * DC_LOSS
        out.append(out[-1] + step / max(p, 1.0) * 60)
    return out


def charge_minutes(veh, kw, soc0, soc1, factor=1.0, ac=False):
    t = charge_table(veh, kw, factor, ac)
    xs = list(range(101))
    return max(0.0, interp(xs, t, soc1) - interp(xs, t, soc0))


def soc_after(veh, kw, soc0, minutes, factor=1.0, ac=False):
    """Akkustand nach einer Ladezeit."""
    t = charge_table(veh, kw, factor, ac)
    xs = list(range(101))
    return interp(t, xs, interp(xs, t, soc0) + minutes)
