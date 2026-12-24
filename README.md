# Ioniq App

App für den Hyundai Ioniq 3 als Erweiterung für Home Assistant: Status, Ladeprotokoll, Leasing-Kilometer und ein Ladeplaner, der während der Fahrt neu plant.

Privates Projekt, steht in keiner Verbindung zu Hyundai.

## Was sie kann

- **Auto:** Akku, Reichweite nach eigenem Verbrauch, Türen, Reifendruck, Kilometerstand
- **Route:** Ladestopps nach Akkustand, Tempo, Wetter, Ladekurve und Strompreis, Übergabe an Google Maps
- **Fahrt:** rechnet den Akku mit, erkennt Mehrverbrauch und Abweichungen, plant neu und schickt eine Mitteilung
- **Laden:** Protokoll mit Energie und Kosten je Ladung
- **Leasing:** erlaubte gegen gefahrene Kilometer, Prognose bis zum Vertragsende
- **Tankpreise:** alle Tankstellen im Umkreis von bis zu 25 km als Sensoren für Karte und Liste, unterwegs um das Handy statt um das Zuhause. Braucht einen eigenen, kostenlosen Schlüssel von [Tankerkönig](https://onboarding.tankerkoenig.de), Eingabe in der App unter „Mehr“ → „Tankpreise“

## Aussehen für Dashboards

Die Erweiterung bringt das Aussehen der App auch auf die Dashboards von Home Assistant:

- Farbschema „Ioniq“ für hell und dunkel, auswählbar im Profil. Die Datei liegt nach dem ersten Start in `themes/ioniq.yaml`
- Karten `custom:ioniq-…`: `title`, `hero` (Ring mit drei Werten), `stat` (große Zahl), `trio`, `chart` (Verlauf mit Umschalter), `list` (auch mit Schaltern), `agenda`, `todo`, `now` und `days` (Wetter), `map` (Karte mit beschrifteten Nadeln), `pick` (Auswahl für einen Dropdown-Helfer), `player`, `buttons`, `hint`, `text`, `tabs` (Leiste unten für schmale Geräte)

Texte und Werte dürfen Vorlagen sein, `~km~` setzt eine Einheit klein. Tippziele gehen kurz als Pfad, Adresse oder Entität:

```yaml
type: custom:ioniq-stat
name: Auto
icon: car
color: green
value: "{{ states('sensor.ioniq_3_battery_level') | round }}~%~"
meter:
  value: "{{ states('sensor.ioniq_3_battery_level') }}"
note: "{{ states('sensor.ioniq_app_reichweite_alltag') }} km"
tap: /ioniq-app
grid_options:
  columns: 6
```

## Datenquellen

Eine davon reicht:

- [Pleos Vehicle Data](https://github.com/jouwdan/ha-pleos), die offizielle Hyundai-Schnittstelle
- [Kia Uvo / Hyundai Bluelink](https://github.com/Hyundai-Kia-Connect/kia_uvo)
- Android Auto über die Home-Assistant-App (Sensor „Car battery“)

Tankpreise liefert Tankerkönig, höchstens alle zehn Minuten.

Ohne Schlüssel nutzt die App OSRM, OpenStreetMap (Overpass, Photon) und Open-Meteo. Mit einem kostenlosen TomTom-Schlüssel kommen Verkehr und mehr Säulen dazu.

## Karte mit Nadeln

`pins` ist eine Vorlage, die eine Liste liefert. Überlappen sich Nadeln, bleiben die besten lesbar und der Rest wird zum Punkt. Beispiel mit den Tankpreisen:

```yaml
type: custom:ioniq-map
me: person.ich
credit: "Preise: Tankerkönig (CC BY 4.0)"
pins: >-
  {% set l = state_attr('sensor.ioniq_app_tankstellen_offen', 'stations') or [] %}
  {% set ns = namespace(p=[]) %}
  {% for s in l | selectattr('open') | selectattr('e10') | sort(attribute='e10') %}
  {% set ns.p = ns.p + [{'lat': s.lat, 'lon': s.lon, 'km': s.km, 'rank': loop.index, 'best': loop.first,
  'text': s.e10, 'name': s.name, 'note': s.street, 'tap': 'https://www.google.com/maps/dir/?api=1&destination=' ~ s.lat ~ ',' ~ s.lon}] %}
  {% endfor %}{{ ns.p }}
```

## Installieren

1. Marketplace öffnen, „Add from link“, diese Adresse eintragen, Kategorie Integration
2. Installieren und Home Assistant neu starten
3. Einstellungen → Geräte & Dienste → Integration hinzufügen → „Ioniq App“

Die App steht danach in der Seitenleiste. Unter `/ioniq/` lässt sie sich auf dem Handy als eigene App installieren.

## Fremde Bestandteile

- MapLibre GL JS (BSD-3-Clause)
- Schrift Inter (SIL Open Font License 1.1)
- Symbole der Karten: Lucide (ISC-Lizenz, teils aus Feather, MIT-Lizenz)
- Umrisse der Offline-Karte: Natural Earth (gemeinfrei) über world-atlas
- Tankpreise: Tankerkönig (CC BY 4.0), Daten der Markttransparenzstelle für Kraftstoffe
- Karten: OpenFreeMap, OpenMapTiles. Daten: © OpenStreetMap-Mitwirkende
