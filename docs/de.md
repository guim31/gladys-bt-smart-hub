# BT Smart Hub

Verfolge deinen **BT Smart Hub** in Gladys Assistant: wer zu Hause ist, wie viele Geräte verbunden
sind, und eine Meldung, wenn ein nie gesehenes Gerät deinem Netzwerk beitritt. Alles bleibt in
deinem lokalen Netzwerk: Die Integration liest die Seiten der Weboberfläche des Hubs, ohne Passwort
und ohne Cloud. Die Integration liest nur: Am Hub wird nie etwas geändert.

Ohne die Hardware entwickelt: Rückmeldungen willkommen, in
[den Issues des Projekts](https://github.com/guim31/gladys-bt-smart-hub/issues). Diese Integration
ist nicht mit BT verbunden.

## Überblick

- **Anwesenheit**: Jedes Gerät, das du wählst (ein Handy, ein Laptop, ein NAS am Kabel), wird ein
  Anwesenheitssensor, anwesend, solange der Smart Hub es als verbunden zeigt, über WLAN, eine
  WLAN-Disc oder Kabel.
- **Der Hub**: die verbundenen Geräte und, bei einem Smart Hub 2, seit wann der Hub läuft, seine
  Firmware und seine WLAN-Discs.
- **Neue Geräte**: ein Szenen-Auslöser, wenn der Hub ein Gerät listet, das er bisher nicht kannte.
- **Szenen**: ein verfolgtes Gerät ist angekommen oder gegangen, ein neues Gerät; eine Aktion, die
  den Hub sofort abfragt.
- **Widgets**: der BT Smart Hub und die Geräte zu Hause.

## Voraussetzungen

- Ein **BT Smart Hub 2** oder ein **BT Smart Hub** (Home Hub 6) in deinem lokalen Netzwerk. Kein
  Passwort nötig: Die Integration liest, was der Hub auf seiner Seite „My devices“ zeigt.
- Gladys Assistant 5.3 oder neuer, im selben lokalen Netzwerk wie der Hub.

## Konfiguration

- **Adresse des Smart Hubs**: `192.168.1.254` (Standard) oder die Adresse deines Hubs, bei Bedarf
  mit `:port`.
- **Modell**: „Automatisch erkennen“ (Standard) probiert zuerst die Seiten des Smart Hub 2, dann
  die Anmeldung des Smart Hub (Home Hub 6). Wähle das Modell, wenn die Erkennung fehlschlägt.
- **Aktualisierungsintervall**: 30 Sekunden bis 5 Minuten (standardmäßig 1 Minute).
- **Abwesenheitsverzögerung (Minuten)**: Ein nicht mehr gesehenes Gerät gilt erst nach dieser
  Verzögerung als abwesend (standardmäßig 5 Minuten, 0 bis 60).
- **Sprache der Namen**: Sprache der Geräte- und Funktionsnamen (standardmäßig Französisch),
  festgelegt, wenn ein Gerät zu Gladys hinzugefügt wird.

## Geräte

Öffne den Tab **Entdecken** der Integration: Zuerst kommt der Hub, dann die Geräte, die er kennt,
die verfolgten zuerst, dann die mit Namen, dann die zuletzt gesehenen (höchstens 250).

### Der BT Smart Hub

Nach seinem Modell benannt („BT Smart Hub 2“), mit den Funktionen, die der Hub bereitstellt:

| Funktion          | Bedeutung                                     |
| ----------------- | --------------------------------------------- |
| Verbundene Geräte | jetzt mit dem Hub verbundene Geräte           |
| Hub läuft seit    | Stunden seit dem Start des Hubs (Smart Hub 2) |
| Firmware-Version  | die Softwareversion des Hubs (Smart Hub 2)    |

Nichts ist steuerbar.

### Netzwerkgeräte (Anwesenheit)

Jedes hinzugefügte Gerät erhält eine Funktion, **Anwesenheit**: 1, solange der Hub es als verbunden
zeigt, 0, sobald es während der Abwesenheitsverzögerung nicht mehr gesehen wurde. Ein schlafendes
Handy verlässt das WLAN für ein paar Minuten: Behalte eine Verzögerung von ein paar Minuten. Wenn
der Hub nicht gelesen werden kann, ändern sich die Anwesenheiten nicht.

## Widgets

- **BT Smart Hub**: die verbundenen Geräte (von denen, die der Hub kennt), dann, bei einem Smart
  Hub 2, die Zeit seit dem Start, die Firmware und der Zustand jeder WLAN-Disc. Einstellungen:
  Laufzeit und Firmware anzeigen, WLAN-Discs anzeigen.
- **Geräte zu Hause**: die verfolgten Geräte mit dem Namen, den du ihnen in Gladys gegeben hast,
  anwesende zuerst, und seit wann ein abwesendes Gerät weg ist. Einstellung: alle verfolgten
  Geräte oder nur anwesende Geräte.

## Szenen-Auslöser

- **Ein verfolgtes Gerät ist angekommen**: Eines der zu Gladys hinzugefügten Geräte ist wieder
  verbunden. Variablen: Gerät, Gerätename, MAC-Adresse, IP-Adresse.
- **Ein verfolgtes Gerät ist gegangen**: Eines der zu Gladys hinzugefügten Geräte wurde während der
  Abwesenheitsverzögerung nicht gesehen. Dieselben Variablen.
- **Ein neues Gerät ist im Netzwerk**: Der Hub listet ein Gerät, das er seit dem Start der
  Integration nicht gelistet hat (ein Besuch, ein unbekanntes Gerät). Variablen: Gerätename,
  MAC-Adresse, IP-Adresse. Der Hub merkt sich die gesehenen Geräte: Ein bekanntes Gerät, das
  zurückkommt, ist nicht neu.

Bei der ersten Abfrage nach einem Start wird kein Ereignis ausgelöst, nur bei einer Änderung, und
auch nicht nach einem Neustart des Hubs.

## Szenen-Aktionen

- **Smart Hub jetzt abfragen**: Fragt den Hub sofort ab und gibt den nächsten Schritten der Szene
  zwei Werte: Verbundene Geräte, Anwesende verfolgte Geräte. Ein Hub, der nicht antwortet, wird rot
  angezeigt.

## Konfigurationsaktionen

- **Verbindung testen**: Erkennt das Modell erneut und fragt den Hub ab, dann zeigt sie Modell,
  Firmware, Anzahl der Geräte und der WLAN-Discs. Ein Fehler wird rot mit seinem Grund angezeigt.

## Szenenbeispiele

- „Wenn **Ein verfolgtes Gerät ist gegangen** und niemand anwesend ist, schalte die Lichter aus.“
- „Wenn **Ein neues Gerät ist im Netzwerk**, schick mir seinen Namen und seine MAC-Adresse.“
- „Wenn **Ein verfolgtes Gerät ist angekommen** (das Handy eines Kindes), schick mir eine
  Nachricht.“

## Netzwerknutzung

Die Integration liest den Hub wie seine Weboberfläche und wie die Home-Assistant-Integration. Bei
einem **Smart Hub 2**: `GET /cgi/cgi_basicMyDevice.js` (die Geräte), dann `GET /cgi/cgi_owl.js`
(der Hub und seine Discs), zwei kleine Seiten pro Abfrage. Bei einem **Smart Hub** (Home Hub 6):
die eingebaute Gast-Anmeldung, dann die Liste der Geräte, zwei kleine Anfragen an `/cgi/json-req`.
Es wird kein Passwort gesendet, nichts geht ins Internet.

## Fehlerbehebung

- **Der Smart Hub antwortet unter dieser Adresse nicht**: Prüfe die Adresse (standardmäßig
  `192.168.1.254`) und dass Gladys im selben Netzwerk wie der Hub ist.
- **Kein BT Smart Hub dieses Modells unter dieser Adresse**: Ein anderes Gerät antwortet dort, oder
  das gewählte Modell ist nicht das des Hubs: Wähle „Automatisch erkennen“ oder das andere Modell.
- **Weder Laufzeit noch Firmware**: Der Smart Hub (Home Hub 6) zeigt sie ohne Passwort nicht, und
  manche Firmwares des Smart Hub 2 auch nicht.

`LOG_LEVEL=debug` zeigt jede Abfrage in den Protokollen der Integration.

## Grenzen

- Ohne die Hardware entwickelt und getestet, gegen eine Simulation des Hubs nach den Antworten, die
  die Bibliothek der Home-Assistant-Integration liest und testet (im README genannt): auf einem
  echten Hub zu bestätigen, vor allem beim Smart Hub (Home Hub 6).
- Der Zustand der Internetverbindung wird nicht gelesen: Der Hub zeigt ihn ohne Passwort nicht.
- Die Anwesenheit folgt der Geräteliste des Hubs: Ein Handy mit zufälliger MAC-Adresse pro
  Netzwerk erscheint unter dieser Adresse.
- Die Integration liest nur: kein Abschalten des WLANs, kein Neustart.
