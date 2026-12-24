# Ioniq App

App für den Hyundai Ioniq 3 als Erweiterung für Home Assistant: Status, Ladeprotokoll, Leasing-Kilometer und ein Ladeplaner, der während der Fahrt neu plant.

Privates Projekt, steht in keiner Verbindung zu Hyundai.

## Was sie kann

- **Auto:** Akku, Reichweite nach eigenem Verbrauch, Türen, Reifendruck, Kilometerstand
- **Route:** Ladestopps nach Akkustand, Tempo, Wetter, Ladekurve und Strompreis, Übergabe an Google Maps
- **Fahrt:** rechnet den Akku mit, erkennt Mehrverbrauch und Abweichungen, plant neu und schickt eine Mitteilung
- **Laden:** Protokoll mit Energie und Kosten je Ladung
- **Leasing:** erlaubte gegen gefahrene Kilometer, Prognose bis zum Vertragsende

## Datenquellen

Eine davon reicht:

- [Pleos Vehicle Data](https://github.com/jouwdan/ha-pleos), die offizielle Hyundai-Schnittstelle
- [Kia Uvo / Hyundai Bluelink](https://github.com/Hyundai-Kia-Connect/kia_uvo)
- Android Auto über die Home-Assistant-App (Sensor „Car battery“)

Ohne Schlüssel nutzt die App OSRM, OpenStreetMap (Overpass, Photon) und Open-Meteo. Mit einem kostenlosen TomTom-Schlüssel kommen Verkehr und mehr Säulen dazu.

## Installieren

1. Marketplace öffnen, „Add from link“, diese Adresse eintragen, Kategorie Integration
2. Installieren und Home Assistant neu starten
3. Einstellungen → Geräte & Dienste → Integration hinzufügen → „Ioniq App“

Die App steht danach in der Seitenleiste. Unter `/ioniq/` lässt sie sich auf dem Handy als eigene App installieren.

## Fremde Bestandteile

- MapLibre GL JS (BSD-3-Clause)
- Schrift Inter (SIL Open Font License 1.1)
- Umrisse der Offline-Karte: Natural Earth (gemeinfrei) über world-atlas
- Karten: OpenFreeMap, OpenMapTiles. Daten: © OpenStreetMap-Mitwirkende
