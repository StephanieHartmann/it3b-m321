# Spezifikation — Chat-Oberfläche

Modul M321 · Bewertung 3. Überarbeitet nach dem offiziellen Aufgabenblatt: Die Szenarien S1–S8 stammen wörtlich von dort. Die erste Fassung dieser Spezifikation war aus dem Gesamtplan entstanden (siehe Umplanung in docs/plan-chat-oberflaeche.md).

## Zweck

Die erste Oberfläche der Chat-App im Browser. Man gibt einen Namen ein, wählt einen Raum, liest den Verlauf, sieht neue Nachrichten live und sendet selbst. Der Browser spricht dabei **nur mit dem Gateway** (`localhost:8080`). Das Gateway liefert die Seite aus und leitet alle Aufrufe an den `chat-service` weiter. Speicherweg (Bewertung 1) und Anzeigeweg (Bewertung 2) bleiben unverändert. Am Backend kommt nur ein einziger lesender Endpunkt dazu (siehe 3).

## 1. Technologie

Die Oberfläche ist reines HTML, CSS und JavaScript, ohne Framework und ohne Build-Schritt: kein React, kein npm, kein Bundler. Die Datei im Repo ist genau die Datei, die der Browser bekommt, und jede Zeile lässt sich im Code-Review vorlesen und erklären (`CLAUDE.md`). Das Gateway ist nginx, das die Dateien ausliefert und `/api` und `/stream` an den `chat-service` weiterleitet.

## 2. Aufbau

Drei Teile:

**`web-ui/`**: die statische Seite. `index.html` (Gerüst), `app.js` (Verhalten), `style.css` (Aussehen). Dazu kommen Tests in `web-ui/test/` (siehe Plan, Schritt 9).

**`gateway/`**: nginx, der **einzige Dienst mit veröffentlichtem Port** (`8080` auf dem Host):

| Pfad | Ziel im Docker-Netz | Besonderheit |
|------|---------------------|--------------|
| `/` | statische Dateien aus `web-ui/` | — |
| `/api/…` | `chat-service:8080` | normaler Proxy |
| `/stream` | `chat-service:8080` | SSE: `proxy_buffering off`, `proxy_read_timeout 1h`, HTTP/1.1 ohne `Connection: close` |

*Grund für die SSE-Regel:* Ohne sie sammelt nginx die Antwort im Puffer, und weil ein Stream nie endet, käme keine Nachricht an. Zudem trennt nginx nach 60 s ohne Daten, auch wenn der Raum nur still ist.

**`chat-service/`**: läuft im Compose nur mit `expose: 8080`, ohne `ports:`. Neu ist ein lesender Endpunkt für alle Räume (siehe 3).

**Warum kein CORS:** Seite, `/api` und `/stream` kommen von derselben Origin (`http://localhost:8080`). CORS greift nur bei Aufrufen an eine *andere* Origin. Ob ein Aufruf cross-origin ist, entscheidet der Browser, und von der Weiterleitung im Docker-Netz weiss er nichts.

## 3. Vertrag

Alle Pfade sind relativ, also am Gateway `http://localhost:8080`.

| Aufruf | Zweck | Format der Anfrage | Antwort |
|--------|-------|--------------------|---------|
| `GET /` (und `/app.js`, `/style.css`) | die Seite | — | `200`, HTML / JavaScript / CSS |
| `GET /api/rooms/all` | **neu:** alle Räume | — | `200`, JSON-Liste `[{ id, name, createdBy, createdAt }]`, möglicherweise leer |
| `GET /api/messages?roomId=…` | Verlauf eines Raums | `roomId` als UUID | `200`, JSON-Liste `[{ id, roomId, sender, text, sentAt }]`, **neueste zuerst**, höchstens 50; `400` bei ungültiger UUID |
| `GET /stream?roomId=…` | Live-Nachrichten eines Raums | `roomId` als UUID; bei Neuverbindung setzt der Browser selbst den Header `Last-Event-ID` | `200`, `text/event-stream`; pro Nachricht `id:` = Nachrichten-ID, `data:` = Nachricht als JSON (Felder wie im Verlauf) |
| `POST /api/messages` | Nachricht senden | JSON `{ roomId, sender, text }`, `Content-Type: application/json` | `202` mit der angenommenen Nachricht; `400`, wenn `roomId` fehlt oder `sender` oder `text` leer sind |

`sentAt` ist ein Zeitpunkt in UTC im ISO-Format (z. B. `2026-12-17T10:28:10.331Z`). Die Seite zeigt ihn in der Ortszeit des Browsers als `HH:MM`.

**Neuer Endpunkt `GET /api/rooms/all`, Begründung:** Der bestehende `GET /api/rooms?username=…` liefert nur die Räume, in denen der Name **Mitglied** ist. Ein frisch eingegebener Name ist nirgends Mitglied, die Liste wäre leer, und S2–S4 liessen sich nicht durchspielen. Laut Aufgabenblatt soll jeder eingegebene Name jeden Raum betreten können. Deshalb kommt ein lesender Endpunkt dazu, der alle Räume liefert. Das ist eine kleine Backend-Änderung, wie das Aufgabenblatt sie erlaubt: eine Abfrage im `RoomRepository`, eine Methode im `RoomService` und eine im `RoomController`. Der bestehende Endpunkt bleibt unverändert, damit nichts bricht, was ihn schon nutzt (Tests, später JavaFX). Ein Konflikt mit `DELETE /api/rooms/{id}` entsteht nicht: `all` ist ein fester Pfad, und es gibt kein `GET /api/rooms/{id}`.

**Abgrenzung zur Raumverwaltung (offener Konflikt):** docs/spec-raumverwaltung.md sieht vor, dass `POST` und `GET /api/messages` nur noch **Mitglieder** durchlassen (`403` sonst). Dieser Teil ist noch nicht gebaut (plan-raumverwaltung.md, Schritt 3). Würde er gebaut, könnte ein eingegebener Name in fremden Räumen weder lesen noch senden, und das widerspricht dem Aufgabenblatt. Für diese Abgabe gilt: **keine Mitgliedsprüfung beim Lesen und Senden.** Wie beides später zusammenpasst, wird mit dem Login (Keycloak) entschieden.

## 4. Bildschirme und Verhalten

### Bildschirm 1: Name eingeben

```
+------------------------------------------------------+
|  M321 Chat                                           |
+------------------------------------------------------+
|                                                      |
|        Wie heisst du?                                |
|        +-------------------------+  +--------+       |
|        | Anna                    |  | Weiter |       |
|        +-------------------------+  +--------+       |
|        (Fehlerzeile, z. B. "Bitte einen Namen        |
|         eingeben.")                                  |
|                                                      |
+------------------------------------------------------+
```

- Beim Öffnen der Seite ist nur dieser Bildschirm sichtbar. Raumliste und Chat erscheinen erst, wenn ein Name eingegeben ist.
- Der Name wird ohne Leerzeichen am Anfang und Ende übernommen. Ein leerer Name (auch nur Leerzeichen) wird nicht angenommen, stattdessen erscheint eine Meldung. Höchstens 100 Zeichen (`sender` ist in der Datenbank `VARCHAR(100)`).
- Der Name gilt für dieses Fenster, bis die Seite neu geladen wird. Zwei Fenster können darum zwei verschiedene Namen haben (S3). Er wird als `sender` beim Senden mitgeschickt und dient zur Unterscheidung eigen/fremd.

### Bildschirm 2: Raumliste und Chat

```
+------------------------------------------------------------------+
|  M321 Chat                                  Angemeldet als Anna  |
+--------------------+---------------------------------------------+
|  Räume             |  Allgemein                                  |
|                    |  (Status: "Verbindung unterbrochen –        |
|  > Allgemein  <    |   verbinde neu …", sonst leer)              |
|    Projekt         |  +---------------------------------------+  |
|                    |  | Ben  10:41                            |  |
|                    |  | Hallo zusammen                        |  |
|                    |  |                    Anna  10:42        |  |
|                    |  |                    Hallo Ben!         |  |
|                    |  |                                       |  |
|                    |  +---------------------------------------+  |
|                    |  +-----------------------------+ +-------+  |
|                    |  | Nachricht schreiben …       | |Senden |  |
|                    |  +-----------------------------+ +-------+  |
|                    |  (Fehlerzeile, z. B. "Senden fehlgeschlagen")|
+--------------------+---------------------------------------------+
```

**Verhalten:**

- **Räume:** Nach der Namenseingabe lädt die Seite `GET /api/rooms/all` und zeigt jeden Raum als anklickbaren Eintrag. Der gewählte Raum ist hervorgehoben.
- **Raum wählen:** Die Seite schliesst zuerst den Stream des bisherigen Raums, leert die Nachrichtenliste, lädt den Verlauf (`GET /api/messages`) und öffnet danach den Stream des neuen Raums. Der Verlauf kommt neueste zuerst, angezeigt wird **die älteste oben**. Es ist nie mehr als ein Stream offen. Eine Verlaufs-Antwort, die nach einem schnellen Weiterklicken zu einem anderen Raum noch eintrifft, wird verworfen.
- **Eine Nachricht anzeigen:** Jede Nachricht zeigt **Absender und Uhrzeit** (`HH:MM`) und darunter den Text. **Eigene Nachrichten** (Absender = eingegebener Name) stehen rechts und haben eine andere Hintergrundfarbe, fremde stehen links. Verlauf und Stream laufen durch **dieselbe** Anzeige-Funktion.
- **Als Text einsetzen:** Absender, Text und Raumname kommen mit `textContent` in die Seite, **nie mit `innerHTML`**. *Grund:* `innerHTML` liest den Text als HTML, und `<img src=x onerror=alert(1)>` liefe dann im Browser aller Leser (XSS).
- **Lange Wörter:** Ein Text ohne Leerzeichen bricht innerhalb der Nachricht um (`overflow-wrap: anywhere`). Er macht die Liste nicht breiter und schiebt das Eingabefeld nicht aus dem Bild.
- **Doppelte:** Die Seite merkt sich die `id` jeder angezeigten Nachricht des aktuellen Raums. Eine `id`, die schon angezeigt wird, wird nicht noch einmal eingefügt.
- **Senden:** Das geht per Knopf oder Enter mit `POST /api/messages`. Ist der Text leer oder besteht er nur aus Leerzeichen, wird **nichts gesendet**. Das Feld wird **erst nach einer `2xx`-Antwort** geleert. Bei einem Netzwerkfehler oder einem Status `>= 400` bleibt der Text stehen, und die Fehlerzeile zeigt eine verständliche Meldung („Senden fehlgeschlagen: keine Verbindung zum Server.“). Die eigene Nachricht erscheint über den Stream, nicht durch lokales Einfügen.
- **Verbindung weg und Neuverbindung:** Reisst der Stream ab, zeigt die Statuszeile „Verbindung unterbrochen – verbinde neu …“. Solange der Browser es selbst wieder versucht (`readyState` `CONNECTING`), tut die Seite nichts weiter, denn der Browser schickt dabei `Last-Event-ID`, und der Server holt das Verpasste nach. **Gibt der Browser auf** (`readyState` `CLOSED`, z. B. weil das Gateway mit `502` antwortet, solange der `chat-service` startet), verbindet die Seite **selbst** neu: Sie wartet ein paar Sekunden, lädt den Verlauf und öffnet einen neuen Stream. Die Liste wird dabei **nicht** geleert. Was schon angezeigt ist, fällt über die `id` heraus, und dazugekommene Nachrichten werden angehängt. Steht die Verbindung wieder, verschwindet die Statusmeldung.

## 5. Szenarien

- **S1**: Frischer Klon, `.env` aus `.env.example`, `docker compose up -d --build`, dann `http://localhost:8080` → die Oberfläche erscheint; nur der `gateway` veröffentlicht einen Port (8080). *Grund:* einziger `ports:`-Eintrag im Compose, alles andere nur mit `expose` im Netz `chat-net`.
- **S2**: Namen **eingeben** (Eingabefeld, nicht fest im Code), Raum wählen → der Verlauf erscheint, älteste oben, **mit Absender und Uhrzeit**. *Grund:* Bildschirm 1, Anzeige mit `sender` und `sentAt`, Verlauf rückwärts durchlaufen.
- **S3**: Zwei Fenster, zwei verschiedene Namen, derselbe Raum, je drei Nachrichten → jede erscheint im anderen nach höchstens 2 s, genau einmal; eigene und fremde Nachrichten sind auf einen Blick zu unterscheiden. *Grund:* beide Fenster hängen per SSE am selben Raum, Doppelte fallen über die `id` heraus, eigene sind rechts und anders gefärbt.
- **S4**: Drittes Fenster in Raum B, dann Raumwechsel nach A ohne Neuladen → in B erscheint nichts aus A; nach dem Wechsel der Verlauf von A, und dort live. Setzt mindestens zwei Räume voraus. *Grund:* ein Stream pro Fenster, beim Wechsel erst `close()`, dann neu; zweiter Demo-Raum in `db/02-demo-data.sql`.
- **S5**: `docker compose restart chat-service`, währenddessen zwei Nachrichten aus dem anderen Fenster → die Seite zeigt, dass die Verbindung weg ist, verbindet sich selbst neu, zeigt danach alle, keine doppelt. *Grund:* Statuszeile, Neuverbindung durch den Browser mit `Last-Event-ID` bzw. durch die Seite nach `CLOSED`, Doppelte über die `id`.
  *Hinweis:* Mit nur einer `chat-service`-Instanz nimmt während des Neustarts niemand Nachrichten an. Das andere Fenster zeigt dann den Sendefehler aus S7 und behält den Text. Gesendet wird, sobald der Dienst wieder antwortet, und das erste Fenster muss die zwei Nachrichten danach zeigen.
- **S6**: `<img src=x onerror=alert(1)>` steht als Text da (kein Alarm); 2000 Zeichen ohne Leerzeichen brechen um, ohne das Layout zu sprengen; eine leere Nachricht lässt sich nicht senden. *Grund:* `textContent`, `overflow-wrap: anywhere`, Prüfung auf leeren Text vor dem `POST`.
- **S7**: `docker compose stop chat-service`, dann senden → verständliche Fehlermeldung, der Text bleibt im Eingabefeld; nach dem Start ist er sendbar. *Grund:* geleert wird erst nach `2xx`.
- **S8**: Quelltext und README nach `CLAUDE.md` (Kommentar über jeder Funktion, sprechende Namen); das README sagt, wie man startet; `.env` und `node_modules` sind nicht im Repo. *Grund:* Code-Review; `.gitignore` enthält beide, die Tests installieren ihre Werkzeuge nur im Container.

## 6. Extras

Keine Extras in dieser Abgabe.

## 7. Abnahmekriterien

| Nr | Kriterium (bestanden, wenn …) | Gemessen mit |
|----|-------------------------------|--------------|
| S1 | Seite erscheint unter `localhost:8080`; in `docker compose ps` hat nur `gateway` einen Port (`0.0.0.0:8080->80`) | frischer Klon, `cp .env.example .env`, `docker compose up -d --build`, Browser öffnen; `docker compose ps`; `curl localhost:5432` schlägt fehl |
| S2 | ohne eingegebenen Namen kein Chat; nach Namen und Raumwahl steht der Verlauf älteste oben, jede Zeile mit Absender und `HH:MM` | Seite öffnen, Namen eingeben, Raum „Allgemein“ wählen, Reihenfolge mit den Demo-Daten vergleichen; `grep` in `app.js`: kein fester Name als Konstante |
| S3 | jede der 6 Nachrichten im jeweils anderen Fenster nach ≤ 2 s, genau einmal; eigene rechts/andersfarbig | zwei Fenster (Anna, Ben), gleicher Raum, abwechselnd je 3 senden, mit Stoppuhr schauen; Liste durchzählen |
| S4 | Fenster in B zeigt keine Nachricht aus A; nach Wechsel nach A der Verlauf von A und neue Nachrichten live; im Netzwerk-Tab nur ein offener `/stream` | Fenster 1 und 2 in A, Fenster 3 in B; in A senden; Fenster 3 nach A wechseln (ohne Neuladen), erneut in A senden; Entwicklertools, *Netzwerk*, Filter `stream` |
| S5 | Statuszeile zeigt den Abbruch; danach ohne Zutun wieder verbunden; beide Nachrichten genau einmal | beide Fenster im selben Raum, `docker compose restart chat-service`, im zweiten Fenster zwei Nachrichten senden (bei Sendefehler nach dem Neustart erneut); erstes Fenster beobachten, durchzählen; zusätzlich automatischer Test (Plan, Schritt 9) |
| S6 | Text `<img src=x onerror=alert(1)>` erscheint wörtlich, kein Alarm; 2000 Zeichen ohne Leerzeichen umgebrochen, keine waagrechte Bildlaufleiste, Eingabefeld sichtbar; leere Nachricht erzeugt keinen `POST` | die drei Eingaben senden; Netzwerk-Tab bei leerer Nachricht; zusätzlich automatischer Test (Plan, Schritt 9) |
| S7 | Fehlermeldung sichtbar, Text steht noch im Feld; nach `docker compose start chat-service` geht derselbe Text durch | `docker compose stop chat-service`, Text senden, ansehen; `start`, erneut senden |
| S8 | Kommentar über jeder Funktion, sprechende Namen; README-Abschnitt zum Starten; `.env` und `node_modules` nicht im Repo | Code-Review; `git ls-files \| grep -E "\.env$\|node_modules"` liefert nichts |

## 8. Ausserhalb dieser Abgabe

- **Keycloak und Login.** Der Name ist eine freie Eingabe, ohne Passwort und ohne Prüfung. Damit bleibt auch PLANUNG.md offener Punkt 2 (`EventSource` kann keinen `Authorization`-Header senden) offen.
- **Mitgliedsprüfung** beim Lesen, Senden und auf `/stream` (siehe Abgrenzung in 3).
- **Räume anlegen, einladen, löschen** über die Oberfläche. Räume kommen aus den Demo-Daten oder per `curl`.
- **JavaFX-Client** (Gesamtplan Phase 12).
- Weiterleitungen `/auth/…` (Keycloak) und `/rabbit` (PLANUNG.md offener Punkt 6).

**Bekannte Grenze:** Zwischen *Verlauf geladen* und *Stream offen* liegt ein kurzer Moment. Der Verlauf kommt aus der Datenbank, die der `batch-writer` mit etwas Verzögerung füllt. Eine Nachricht genau aus diesem Moment kann fehlen, bis der Raum neu gewählt wird. Ebenso liefert der Verlauf höchstens die letzten 50 Nachrichten. Gehen bei einer Neuverbindung nach `CLOSED` mehr verloren, fehlen die älteren davon in der Anzeige.
