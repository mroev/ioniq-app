"""Verbrauch und Laden des Ioniq 3 mit 42,2-kWh-LFP-Akku.

Fahrwiderstände: cw 0,26, Stirnfläche geschätzt, abgeglichen mit den Messungen am Kia EV2
(gleicher Akku und Antrieb) bei Tempo 130: 21,8 kWh/100 km mild, 25,5 bei 5-7 °C und Regen.
Der Ioniq 3 liegt laut WLTP und EV Database rund 8 % darunter.
Ladekurve: Kia EV2 Standard Range (evkx.net), ADAC-Messung 10-80 % in 28 min.
"""

from dataclasses import dataclass, field

from .geo import interp

# Leistung an der Säule in kW je Akkustand in Prozent.
CURVE = [
    20, 28, 36, 44, 52, 60, 68, 76, 84, 92, 100, 100, 100, 99, 99, 99, 99, 99, 98, 98,
    98, 98, 98, 97, 97, 97, 97, 97, 96, 96, 96, 96, 96, 95, 95, 95, 94, 94, 94, 93,
    92, 92, 92, 91, 90, 90, 90, 89, 88, 88, 88, 87, 86, 86, 86, 85, 76, 68, 59, 50,
    49, 48, 47, 46, 45, 44, 43, 42, 41, 40, 39, 38, 37, 36, 35, 35, 34, 33, 32, 31,
    30, 29, 28, 27, 26, 25, 24, 23, 22, 21, 20, 19, 18, 16, 15, 14, 13, 12, 10, 9, 8,
]
DC_LOSS = 0.94  # vom Zähler der Säule bis in den Akku
AC_LOSS = 0.89

# Bremsen und Anfahren: Zuschlag je Durchschnittstempo.
STOP_GO = ([15, 25, 35, 50, 70, 90, 110], [1.85, 1.65, 1.5, 1.34, 1.15, 1.05, 1.0])


@dataclass
class Vehicle:
    cap: float = 41.0
    mass: float = 1650.0
    cda: float = 0.605
    crr: float = 0.0095
    eta: float = 0.88
    heat_pump: bool = True
    factor: float = 1.0
    ac_kw: float = 11.0
    curve: list = field(default_factory=lambda: list(CURVE))

    @classmethod
    def from_settings(cls, car, factor=1.0):
        return cls(cap=float(car["usable_kwh"]), mass=float(car["mass_kg"]), cda=float(car["cda"]),
                   heat_pump=bool(car["heat_pump"]), factor=factor, ac_kw=float(car["ac_kw"]))


def aux_kw(veh, temp):
    """Grundlast plus Heizen oder Kühlen."""
    heat = 0.06 * max(0.0, 18 - temp) + (0.05 * max(0.0, -2 - temp))
    if not veh.heat_pump:
        heat *= 1.7
    return 0.30 + heat + 0.05 * max(0.0, temp - 24)


def segment_kwh(veh, metres, kmh, temp=15.0, headwind=0.0, rain=False):
    """Energie aus dem Akku für ein Stück Straße. headwind in m/s, positiv = Gegenwind."""
    v = max(kmh, 10.0) / 3.6
    rho = 1.204 * 293.15 / (273.15 + temp)
    air = v + headwind
    aero = 0.5 * rho * veh.cda * air * abs(air)
    crr = veh.crr * (1 + 0.006 * max(-20.0, min(35.0, 20 - temp))) * (1.25 if rain else 1.0)
    wheel = max(0.0, aero + crr * veh.mass * 9.81) * metres / 3.6e6
    drive = wheel * interp(STOP_GO[0], STOP_GO[1], kmh) / veh.eta
    return (drive + aux_kw(veh, temp) * metres / v / 3.6e6 * 1000) * veh.factor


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
        return kw * 0.84
    return kw * 0.96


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
