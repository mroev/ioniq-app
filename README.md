# Ioniq App

App für den Hyundai Ioniq 3 als Erweiterung für Home Assistant: Status, Ladeprotokoll, Leasing-Kilometer und ein Ladeplaner, der während der Fahrt neu plant.

Privates Projekt, steht in keiner Verbindung zu Hyundai.

## Was sie kann

- **Auto:** Akku, Reichweite nach eigenem Verbrauch, Türen, Reifendruck, Kilometerstand, beim Öffnen frisch abgefragt
- **Route:** Ladestopps nach Akkustand, Tempo, Wetter und Höhe je Abschnitt, Ladekurve und dem echten Preis zur Ankunftszeit. Mit Zwischenzielen, Rückfahrt, Wunschankunft, anderen Wegen und Pausen mit WC, Essen oder Einkauf, Übergabe an Google Maps
- **Fahrt:** rechnet den Akku mit, achtet auf Verkehr, Verbrauch und freie Plätze, sucht unterwegs weiter nach etwas Besserem und schickt eine Mitteilung aufs Handy und in Android Auto. Auf bekannten Wegen auch ganz ohne Planung
- **Laden:** Säulen in der Nähe auf Karte und Liste mit Preis, freien Plätzen, Öffnungszeit und den Kosten bis zum Ladeziel, auf Wunsch nur mit WC, Essen oder Einkauf in Laufweite, dazu das Protokoll mit Energie und Kosten je Ladung
- **Termine:** liest Termine mit Ort aus den Kalendern von Home Assistant und rechnet mit Verkehr, Wetter und Akku aus, wann es losgeht, ob ein Ladestopp nötig ist und ob der Akku für den Tag reicht
- **Fahrten:** Fahrtenbuch aus Kilometerstand, Akku und Standort, mit Verbrauch und Kosten je Fahrt, Woche und Monat
- **Verbrauch:** lernt aus jeder Fahrt, was Fahren, Losfahren und Stehen kosten, und rechnet damit Reichweite und Routen
- **Leasing:** erlaubte gegen gefahrene Kilometer, Prognose bis zum Vertragsende
- **Verbindungen:** startet Integrationen neu, deren Dienst im Internet nichts mehr liefert, und sagt Bescheid, wenn das nicht hilft oder eine Anmeldung abläuft
- **Tankpreise:** alle Tankstellen im Umkreis von bis zu 25 km als Sensoren für Karte und Liste, unterwegs um das Handy statt um das Zuhause. Braucht einen eigenen, kostenlosen Schlüssel von [Tankerkönig](https://onboarding.tankerkoenig.de), Eingabe in der App unter „Mehr“ → „Tankpreise“
- **Training:** eigener Eintrag „Training“ in der Seitenleiste mit Rad, Laufen, Kraft, Ernährung und Schlaf, nur für Verwalter, siehe unten

## Route

Die Suche geht jede sinnvolle Folge von Säulen und Ladezielen durch und rechnet die besten auf der echten Strecke nach. Das Ziel darf ein Ort, eine Adresse, Koordinaten oder ein Link aus Google Maps, Apple Karten oder OpenStreetMap sein.

- **Vorschläge:** empfohlen, am günstigsten, am schnellsten, anderer Weg, ohne Autobahn, langsamer ohne Laden. Karten gibt es nur für das, was sich lohnt
- **Fahrweise und Pause:** Tempo, Zeit gegen Preis, Räder hinten oder auf dem Dach, Dachbox, Autobahn, Maut oder Fähren meiden, WC, Essen oder Einkauf an einem Stopp. Essen gilt nur, wenn die Ladung mindestens eine Viertelstunde dauert
- **Geht es besser?** Was ein anderes Tempo, eine andere Abfahrt, ein vollerer Start oder ein Tarif mit Grundgebühr auf dieser Fahrt bringt
- **Belegung:** Die App merkt sich, wie voll die Säulen auf den eigenen Strecken je Wochentag und Stunde sind, und rechnet mit dem Risiko zu warten. Das braucht ein paar Wochen

## Verbrauch

Strom geht auf drei Arten weg: beim Fahren mit den Kilometern, beim Losfahren mit jedem Start im kalten Auto, im Stand mit der Zeit. Die App lernt die drei getrennt. Sonst hielte sie nach einer Woche Kurzstrecke auch die Autobahn für viel zu durstig.

- **Ab der ersten Fahrt:** Jede Fahrt aus dem Fahrtenbuch wird auf ihrer Strecke nachgerechnet, mit Höhe und dem Wetter von damals, und mit dem verglichen, was der Akku verloren hat. Kurze Fahrten zählen wenig, weil sich der Akku nur in halben Prozenten meldet, lange viel. Passt die Strecke nicht zum Kilometerstand, wird nur überschlagen
- **Alltag:** Verbrauch auf den eigenen Straßen beim Wetter von jetzt, mit Losfahren und Stand. Daraus kommt die Reichweite im Alltag
- **Autobahn:** nur das Fahren, dazu einmal Losfahren. Die App sagt dazu, wie sicher sie sich ist, und mit derselben Spanne zeigt der Routenplaner den schlechten Fall
- **Außentemperatur:** Das Auto verrät sie über die Hyundai-Schnittstelle nicht. Die App nimmt eine Wetterstation oder einen Fühler draußen aus Home Assistant, sonst die Wetter-Entität. Auswählen lässt sie sich unter „Mehr“ → „Fahrzeug“

Zu sehen ist alles unter „Auto“ → „Verbrauch“, je Fahrt auch unter „Fahrten“. Wer nicht lernen lassen will, trägt dort einen festen Wert ein.

## Training

Ein Dashboard für Rad, Laufen und Krafttraining: Wochenziele, Form, FTP, Pulszonen, Pace, Bestzeiten, VO2max-Schätzung und Sätze.

- **Strava** kommt über die Integration [ha_strava](https://github.com/craibo/ha_strava), die App braucht keinen eigenen Zugang. Strava erlaubt 100 Abrufe je Viertelstunde für beide zusammen. Nach dem ersten Öffnen dauert es deshalb eine Weile, bis alle Einheiten ausgewertet sind. Danach liegen sie im Zwischenspeicher
- **Sätze** liest sie aus der Beschreibung, die Hevy nach Strava schreibt
- **Ernährung und Schlaf** kommen aus `yazio-tage.json` und `schlaf-tage.json` im Ordner `ioniq_app` der Konfiguration. Ohne die Dateien bleiben die beiden Bereiche leer
- **Einstellungen** für Ziele und Pulszonen stehen unten auf „Heute“ und bleiben in Home Assistant

`web/training.html` und `web/training.js` sind erzeugt. Änderungen gehören in die Vorlage, nicht in diese Dateien.

## Unterwegs

Die Begleitung beginnt mit „Losfahren“ oder von selbst, sobald das Handy oder das Auto einer Planung der letzten Stunden folgt. Biegt die Fahrt bald wieder ab, endet sie still. Alle paar Minuten prüft die App Position, Akku, Verkehr und Belegung. Eine Mitteilung kommt,

- wenn der Akku nicht mehr reicht, die nächste Säule voll oder gestört ist oder die Fahrt die Strecke verlässt. Dann ist der neue Plan schon fertig
- wenn ein anderer Weg oder eine andere Säule klar besser ist oder die Strecke gesperrt ist, siehe unten
- wenn der Verkehr mindestens zehn Minuten kostet, wenn es Zeit zum Vorheizen ist und wenn genug geladen ist
- wenn vom Auto lange kein Akkustand kam. Die Antwort lässt sich direkt in die Mitteilung schreiben

Navigieren tut weiter Google Maps.

### Bessere Route

Alle fünf Minuten fragt die App TomTom, wie lange der Rest auf genau den geplanten Straßen gerade dauert und ob es ab der nächsten Abzweigung schneller geht. Bei neuem Stau oder einer Sperrung sofort, sonst alle zwölf Minuten plant sie den Rest der Fahrt still noch einmal, mit dem Akkustand von jetzt und allen Ladestopps. Bringt das mindestens fünf Minuten (einstellbar) oder das gleiche an Geld, kommt eine Mitteilung wie „Bessere Route: 12 min schneller. Über B70 statt A31. Stau auf der A31, 18 min. Ankunft 17:45 Uhr mit 22 %“.

„Übernehmen“ wechselt, auch vom Bildschirm im Auto aus. Mit „Neue Route selbst öffnen“ startet danach Google Maps, Android fragt dafür einmal nach der Erlaubnis, über anderen Apps zu erscheinen. Wer nichts tut, behält seine Route. Derselbe Vorschlag kommt nur wieder, wenn er deutlich mehr bringt. Unter „Mehr“ → „Mitteilungen“ schickt „Probe senden“ ein Beispiel.

Ohne TomTom-Schlüssel fehlt der Verkehr, dann vergleicht die App nur Säulen und Preise.

### Ohne Planung

Passt der Weg zum nächsten Termin mit Ort, nach Hause oder zu einem Ort, an dem das Auto laut Fahrtenbuch öfter steht, rechnet die App still mit. Dann meldet sie sich nur, wenn der Akku nicht reicht oder ein anderer Weg klar besser ist. Dass wirklich das Auto fährt, erkennt sie an Android Auto, am Standort des Autos oder daran, dass die Fahrt dort beginnt, wo es stand. „Nicht begleiten“ gilt für dieses Ziel zwölf Stunden lang.

## Autodaten

Die Hyundai-Schnittstelle gibt nur weiter, was das Auto zuletzt gemeldet hat, und kann es nicht wecken. Die App fragt sie beim Öffnen, beim Fahren und beim Laden öfter ab und zeigt getrennt, wann gefragt wurde und wann das Auto sich gemeldet hat. Mit Kia Uvo / Hyundai Bluelink als zweiter Quelle weckt ein Knopf das Auto, auf Wunsch auch das Öffnen der App, höchstens 15-mal am Tag.

## Termine

Ein Termin zählt, wenn er eine Uhrzeit und einen Ort hat. Online-Termine, Fußwege und Titel wie „Radtour“ oder „Zug nach …“ fallen weg, weitere lassen sich in der App ausnehmen. Mehrere Termine am Tag werden zu einer Runde, mit langer Pause dazwischen geht es über zu Hause.

Zum Suchen geht der Text im Feld „Ort“ an TomTom oder, ohne Schlüssel, an OpenStreetMap (Photon, Nominatim). Der Titel des Termins bleibt in Home Assistant.

Zwei Mitteilungen gehören dazu, beide abschaltbar: kurz vor der Abfahrt mit Link zu Google Maps und einem Knopf „Nicht mit dem Auto“, der den Titel künftig ausnimmt, und abends, wenn der Akku für den nächsten Tag nicht reicht und das Auto nicht angesteckt ist.

## Android Auto

Die Sensoren `Ziel: beste Säule`, `Ziel: günstigste Säule`, `Ziel: nächster Halt` und `Ziel: nächster Termin` haben Koordinaten. Die App von Home Assistant zeigt sie in Android Auto unter „Navigation“, Antippen startet die Navigation.

## Fragen an den Assistenten

Der eingebaute Assistent von Home Assistant versteht auf Deutsch zum Beispiel: „Wo kann ich günstig laden?“, „Reicht der Akku bis Hamburg?“, „Wann muss ich los?“, „Wie weit komme ich noch?“, „Plane die Route nach Hamburg und zurück“, „Wie viele Kilometer bin ich diese Woche gefahren?“. Die Sätze liegen in `custom_sentences/de/ioniq_app.yaml` und werden bei jedem Update neu geschrieben.

## Update und Pakete

Unter „Mehr“ → „Version“ zeigt die App eine neue Fassung an und installiert sie auf Knopfdruck über den Marketplace, mit Prüfung der Konfiguration und Neustart.

Unter „Mehr“ → „Paket einspielen“ lassen sich Dashboards und Automationen aus einer Datei übernehmen. Die App zeigt vorher, was sich ändert, lässt selbst Geändertes stehen und kann den alten Stand zurückholen. Beides braucht ein Administrator-Konto. Aufbau der Datei, `base` ist der Stand, auf dem die Änderung aufbaut:

```json
{
  "ioniq_paket": 1,
  "name": "Mein Paket",
  "dashboards": {"mein-dashboard": {"title": "Zuhause", "icon": "mdi:home", "config": {"views": []}, "base": null}},
  "automations": {"meine_automation": {"config": {"alias": "…", "triggers": [], "actions": []}, "base": null}}
}
```

## Benutzer

Ein normaler Benutzer sieht in Home Assistant alles. Unter „Mehr“ → „Benutzer“ legt der Besitzer für jeden fest, was er sieht: Bereiche (Energie, Tanken, Wetter), einzelne Kalender, Listen, Seiten und Auswahlfelder. Der erste eingeschaltete Eintrag unter „Seiten“ ist die Startseite.

- Jeder eingeschränkte Benutzer bekommt eine eigene Rechtegruppe von Home Assistant. Sie gilt für Zustände, Suche, Verlauf, Kalender und Dienste, auch wenn die App einmal nicht läuft
- Vorlagen, Logbuch, Statistik, Dashboards, Seitenleiste und Assistent beantwortet Home Assistant, ohne auf Rechte zu sehen. Davor setzt die App eine eigene Prüfung, sie wirkt nur, solange die App läuft. Eine Vorlage geht nur durch, wenn sie auf einer freigegebenen Seite steht
- Auto, Route und alles andere in dieser App sind für eingeschränkte Benutzer gesperrt
- Namen von Entitäten und Geräten bleiben über die Schnittstelle lesbar, ihre Werte nicht
- Wird ein Benutzer in Home Assistant wieder Administrator, gilt die Einschränkung nicht mehr

Home Assistant hat für eigene Gruppen keine öffentliche Schnittstelle. Nimmt eine neue Fassung sie nicht mehr an, sagt die App das auf derselben Seite, und es gilt der letzte Stand.

## Aussehen für Dashboards

Die Erweiterung bringt das Aussehen der App auch auf die Dashboards von Home Assistant:

- Farbschema „Ioniq“ für hell und dunkel, auswählbar im Profil. Die Datei liegt nach dem ersten Start in `themes/ioniq.yaml`
- Karten `custom:ioniq-…`: `title`, `hero` (Ring mit drei Werten), `stat` (große Zahl), `trio`, `chart` (Verlauf mit Umschalter), `list` (auch mit Schaltern), `agenda`, `todo`, `now` und `days` (Wetter), `map` (Karte mit beschrifteten Nadeln), `pick` (Auswahl für einen Dropdown-Helfer), `player`, `buttons`, `hint`, `text`, `tabs` (Leiste unten für schmale Geräte), `board` und `top` (Tafel für ein Tablet an der Wand)
- **Tafel:** `custom:ioniq-board` in einer Ansicht vom Typ „Panel“ füllt den Bildschirm mit Spalten aus anderen Karten und passt die Größe an. Bei Benutzern ohne Verwalterrechte verschwinden die Leisten von Home Assistant, der Bildschirm bleibt an, von 23 bis 6 Uhr gedimmt, und Unterseiten kehren nach drei Minuten zurück. Langes Drücken auf die Uhr holt die Leisten zurück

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

Tankpreise liefert Tankerkönig, höchstens alle zehn Minuten. `… um Zuhause` bleibt immer zu Hause, auch wenn das Handy unterwegs ist, und nennt mit `saving_ct`, wie viel Cent der günstigste Preis unter dem der letzten sieben Tage liegt.

### Ladesäulen

Preise und Belegung kommen aus offenen Daten, ohne Schlüssel:

- Deutschland: [Open ChargePoint DataBase von MobiData BW](https://mobidata-bw.de/dataset/e-ladesaulen), Datenlizenz Deutschland – Namensnennung – Version 2.0. Dort melden die Betreiber selbst, bundesweit
- Niederlande: [NDW](https://opendata.ndw.nu), CC0
- Andere Länder und Lücken: OpenStreetMap, mit Schlüssel auch TomTom, dann meist ohne Preis

Die Daten werden in Kacheln geholt, nur wo sie gebraucht werden, und liegen in `.cache/ioniq_app`, also nicht im Backup.

Als Preis zählt der günstigste Weg ohne Grundgebühr: ein eigener Preis aus der App („Mehr“ → „Strompreise“), der App-Tarif des Betreibers oder der Preis direkt an der Säule samt Start- und Zeitgebühr. Die App-Tarife stehen mit Datum in `prices.py`. Gemeldete Preise können falsch oder veraltet sein, verbindlich ist die Anzeige an der Säule.

Supermärkte ohne Angabe gelten Montag bis Samstag von 7 bis 21 Uhr als offen. Danach sind sie als „evtl. aus“ markiert, und der Planer weicht aus.

Bevorzugte Betreiber bekommen einen kleinen Vorsprung. Liegt keiner davon am Weg oder reicht ein Filter nicht, plant die App mit allen und sagt es dazu. Wer nur bestimmte Betreiber will, bekommt sie auch mit bis zu 12 km Umweg. Rastanlagen der Gegenrichtung und Säulen, die eine Störung melden, fallen weg.

### Standort

Die App von Home Assistant für Android beantwortet die Ortung im Browser nicht. Dort nimmt die App den Standort, den Home Assistant vom Handy kennt, und fragt ihn vorher frisch ab.

Ohne Schlüssel nutzt die App außerdem OSRM, OpenStreetMap (Overpass, Photon) und Open-Meteo. Open-Meteo erlaubt 600 Orte je Minute. Höhen bleiben deshalb für immer gespeichert, das Wetter eine Stunde, und was darüber geht, holt die App nach. Schweigt der Dienst, gilt die Vorhersage der Wetter-Entität in Home Assistant. Was es rund um die Säulen gibt, kommt aus OpenStreetMap und bleibt 45 Tage gespeichert. Mit einem kostenlosen TomTom-Schlüssel kommen Verkehr und die Belegung weiterer Säulen dazu.

### Sensoren

- `Laden am günstigsten`: niedrigster Preis eines offenen Schnellladers im Umkreis von 15 km, mit Betreiber, Adresse und Entfernung
- `Schnelllader offen`: Anzahl, im Attribut `stations` die Liste für Karte und Dashboards
- `Bessere Route`: der offene Vorschlag während der Fahrt, dazu Grund, Minuten, Euro und Ankunft
- `Losfahren`: Abfahrtszeit zum nächsten Termin, dazu Titel, Ort, Dauer, Stau und Akku bei Ankunft
- `Laden nötig`: an, wenn der Akku für die Termine von heute und morgen nicht reicht, mit dem nötigen Ladestand
- `Verbrauch Alltag`: kWh je 100 km beim Wetter von jetzt, in den Attributen aufgeteilt in Fahren, Losfahren und Stand, dazu die Autobahn
- `Verbrauch 30 Tage`: gemessen, mit allem, was im Stand verloren ging
- `Gefahren heute`, `Gefahren in der Woche`, `Gefahren im Monat`: aus dem Kilometerstand
- `Verbindungen gestört`: Anzahl, im Attribut `list` die Namen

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
