# Spezifikation — Chat-Oberfläche

## Zweck

Die erste Oberfläche der Chat-App im Browser: Räume anzeigen, einen Raum wählen, den Verlauf lesen, neue Nachrichten live sehen und selbst Nachrichten senden. Der Browser spricht dabei **nur mit dem Gateway** (`localhost:8080`). Das Gateway liefert die Seite aus und leitet alle Aufrufe an den `chat-service` weiter. Speicherweg (Bewertung 1) und Anzeigeweg (Bewertung 2) bleiben unverändert. Die Oberfläche nutzt nur Endpunkte, die es schon gibt.

**Technik-Entscheidung:** Die Oberfläche ist reines HTML, CSS und JavaScript, **ohne Framework und ohne Build-Schritt** (kein React, kein npm). *Grund:* Im Code-Review muss jede Zeile vorgelesen und erklärt werden können (`CLAUDE.md`). Ein Framework bringt eigene Konzepte mit (Komponenten, State, JSX, Bundler), die über den Stoff des Moduls hinausgehen und das eigentliche Thema verdecken: HTTP-Aufrufe, SSE, Neuverbindung. Ohne Build-Schritt ist die ausgelieferte Datei genau die Datei im Repo. Das weicht bewusst von PLANUNG.md Abschnitt 1 und Gesamtplan Phase 8 ab, die eine React-App vorsehen. Das Gateway ist **nginx**, wie in PLANUNG.md Abschnitt 2.1 geplant.

## 1. Aufbau

Drei Teile:

**`web-ui/`**: die statische Seite. Drei Dateien: `index.html` (Gerüst), `app.js` (Verhalten), `style.css` (Aussehen). Sie werden ohne Umwandlung ausgeliefert.

**`gateway/`**: nginx, der **einzige Dienst mit offenem Port** (`8080` auf dem Host). Er liefert `web-ui/` aus und leitet weiter:

| Pfad | Ziel im Docker-Netz | Besonderheit |
|------|---------------------|--------------|
| `/` | statische Dateien aus `web-ui/` | — |
| `/api/…` | `chat-service:8080` | normaler Proxy |
| `/stream` | `chat-service:8080` | SSE: `proxy_buffering off`, langer `proxy_read_timeout`, HTTP/1.1 ohne `Connection: close` |

*Grund für die SSE-Regel:* Ohne sie sammelt nginx die Antwort im Puffer, bevor er sie weitergibt. Ein Stream endet aber nie, also käme keine Nachricht an. Und nginx trennt nach 60 s ohne Daten die Verbindung (Standard von `proxy_read_timeout`), auch wenn der Raum nur gerade still ist.

**`chat-service/`**: kleine Änderungen, keine neuen Endpunkte. Er läuft im Compose (Dockerfile und Service gibt es seit Bewertung 2), **ohne eigenen veröffentlichten Port**, nur mit `expose: 8080` im Netz `chat-net`.

**Warum kein CORS:** Seite, `/api` und `/stream` kommen alle von derselben Origin (`http://localhost:8080`). Für den Browser ist das eine einzige Website. CORS-Regeln greifen nur bei Aufrufen an eine *andere* Origin, darum braucht der `chat-service` keine CORS-Konfiguration.

## 2. Vertrag

Die Seite nutzt vier Endpunkte, die der `chat-service` schon anbietet:

| Aufruf | Zweck | Antwort |
|--------|-------|---------|
| `GET /api/rooms?username=…` | Räume der Person laden | JSON-Liste der Räume |
| `GET /api/messages?roomId=…` | Verlauf des Raums laden | JSON-Liste der letzten Nachrichten (`id`, `roomId`, `sender`, `text`, `sentAt`) |
| `GET /stream?roomId=…` | Live-Nachrichten des Raums | `text/event-stream`; `id:` = Nachrichten-ID, `data:` = Nachricht als JSON |
| `POST /api/messages` | Nachricht senden | `202`; Körper `{ roomId, sender, text }` |

**Benutzername:** ein **Platzhalter**, fest in `app.js` (oder einmal in einem Eingabefeld eingegeben), solange es kein Login gibt. Er wird als `username` beim Räume-Laden und als `sender` beim Senden mitgeschickt. Mit Keycloak fällt er weg (siehe 5).

## 3. Verhalten

**Normalfall:** Die Seite lädt die Räume und zeigt sie als Liste. Klickt man einen Raum an, lädt die Seite seinen Verlauf und zeigt ihn an. Danach öffnet sie einen `EventSource` auf `/stream?roomId=…`. Jede Nachricht, die dort ankommt, wird unten an die Liste angehängt. Wer Text eingibt und sendet (Knopf oder Enter), schickt ihn per `POST`. Die eigene Nachricht erscheint dann **über den Stream** wie jede andere und wird nicht zusätzlich lokal eingefügt.

Was im Code-Review zählt:

- **Nachricht als Text einsetzen.** Absender und Text kommen mit `textContent` in die Seite, **nie mit `innerHTML`**. *Grund:* `innerHTML` liest den Text als HTML. Eine Nachricht wie `<img src=x onerror=alert(1)>` würde dann im Browser *aller* Leser ausgeführt (Cross-Site-Scripting, XSS). `textContent` zeigt dieselben Zeichen nur als Text an.
- **Raumwechsel: erst schliessen, dann öffnen.** Vor dem Öffnen des neuen `EventSource` wird der alte mit `close()` geschlossen. Es ist also nie mehr als ein Stream offen. *Grund:* Sonst kämen Nachrichten des alten Raums in die Anzeige des neuen, und jeder Wechsel liesse eine Verbindung am Server offen.
- **Neuverbindung mit `Last-Event-ID`.** Reisst der Stream ab, verbindet sich der `EventSource` **selbst** neu und schickt die zuletzt erhaltene `id:` als Header `Last-Event-ID` mit. Der `chat-service` liefert ab dort alles Verpasste nach (aus Bewertung 2, Spec Live-Zustellung S7). Die Seite muss dafür nichts tun. Sie darf den Stream nur nicht selbst schliessen und neu öffnen, denn ein neuer `EventSource` beginnt ohne `Last-Event-ID`.
- **Doppelte über die `id` erkennen.** Die Seite merkt sich die `id` jeder angezeigten Nachricht (pro Raum). Kommt eine `id` ein zweites Mal (Verlauf und Stream überlappen, Nachholen nach Neuverbindung), wird sie nicht noch einmal angezeigt.
- **Senden schlägt fehl: Text bleibt.** Das Eingabefeld wird **erst geleert, wenn der Server mit `2xx` antwortet**. Bei einem Netzwerkfehler oder einem Fehlerstatus bleibt der Text stehen, und die Seite zeigt eine kurze Fehlermeldung. *Grund:* Der Text darf nicht verschwinden, wenn er nie angekommen ist.

Abnahmekriterien:

- **S1**: Der Browser erreicht den `chat-service` nur über das Gateway (`localhost:8080`), ohne CORS. *Grund:* eine Origin für Seite und API (siehe 1).
- **S2**: Frischer Klon mit `.env` aus `.env.example`, `docker compose up -d --build`: alle Dienste laufen, **nur das Gateway** hat einen veröffentlichten Port. *Grund:* Vorgabe aus PLANUNG.md 2.6, genau ein `ports`-Eintrag.
- **S3**: Zwei Browser-Tabs im selben Raum sehen dieselbe neue Nachricht live, ohne Neuladen. *Grund:* beide hängen per SSE am selben Raum, und der `chat-service` schickt jede Nachricht an alle Verbindungen des Raums.
- **S4**: Beim Raumwechsel wird der alte Stream geschlossen, bevor der neue öffnet. Es sind nie zwei offen. *Grund:* `close()` vor `new EventSource(…)`.
- **S5**: Nach einem Neustart des `chat-service` verbindet der `EventSource` mit `Last-Event-ID` neu. Verpasste Nachrichten erscheinen, keine doppelt. *Grund:* Nachholen am Server ab der letzten `id`, Doppelte fallen in der Seite über die `id` heraus.
- **S6**: Eine Nachricht mit HTML oder Script im Text erscheint als sichtbarer Text und wird nicht ausgeführt. *Grund:* `textContent` statt `innerHTML`.
- **S7**: Schlägt das Senden fehl (`chat-service` gestoppt), bleibt der Text im Eingabefeld. *Grund:* geleert wird erst nach einer erfolgreichen Antwort.

## 4. Abnahmekriterien

| Nr | Kriterium (bestanden, wenn …) | Gemessen mit |
|----|-------------------------------|--------------|
| S1 | Seite, `/api` und `/stream` laufen über `localhost:8080`; keine CORS-Fehler, keine CORS-Konfiguration im `chat-service` | Browser-Entwicklertools, Tab *Netzwerk* und *Konsole*; `grep -ri cors chat-service/src` findet nichts |
| S2 | alle Dienste laufen, nur `gateway` hat einen Port | frischer Klon, `cp .env.example .env && docker compose up -d --build`, dann `docker compose ps`; `curl localhost:5432` und Ähnliche schlagen fehl |
| S3 | beide Tabs zeigen die neue Nachricht ohne Neuladen | zwei Tabs, gleicher Raum, in einem senden |
| S4 | nach dem Wechsel genau ein offener `/stream`, der alte ist beendet | Entwicklertools, *Netzwerk*, Filter `stream`: Raum A wählen, dann Raum B; die Anfrage für A ist beendet, bevor B startet |
| S5 | nach dem Neustart neu verbunden, verpasste Nachrichten da, keine doppelt | Raum offen, `docker compose restart chat-service`, im zweiten Tab (oder per `curl`) senden; in *Netzwerk* den Header `Last-Event-ID` der neuen Anfrage prüfen; Liste durchzählen |
| S6 | `<b>fett</b>` und `<img src=x onerror=alert(1)>` erscheinen wörtlich, kein Alert, kein fetter Text | beide Texte senden, Anzeige ansehen |
| S7 | Text steht nach dem Fehlversuch noch im Feld, Fehlermeldung sichtbar | `docker compose stop chat-service`, Text senden |

## 5. Ausserhalb dieser Abgabe

- **Keycloak und Login.** Der Benutzername ist ein Platzhalter. Damit bleibt auch PLANUNG.md offener Punkt 2 (*`EventSource` kann keinen `Authorization`-Header senden*) offen und wird mit Keycloak entschieden.
- **JavaFX-Client** (Gesamtplan Phase 12).
- **Mitgliedsprüfung auf `/stream`.** Wer eine `roomId` kennt, kann den Stream öffnen. Das wird mit dem Login nachgezogen.
- Weiterleitung `/auth/…` an Keycloak und `/rabbit` (PLANUNG.md offener Punkt 6).

**Bezug zu PLANUNG.md offener Punkt 8** (Nachrichtenverlust beim Reconnect): Er ist mit dieser Abgabe gelöst, aber anders als dort geplant. Statt den Verlauf nach einer Neuverbindung per `GET /api/messages` neu zu laden, holt der Server mit `Last-Event-ID` genau das Verpasste nach (S5).

**Bekannte Grenze:** Zwischen *Verlauf geladen* und *Stream offen* liegt ein kurzer Moment. Der Verlauf kommt aus der Datenbank, die der `batch-writer` mit etwas Verzögerung füllt. Eine Nachricht genau aus diesem Moment kann darum fehlen, bis der Raum neu gewählt wird. Für diese Abgabe nehmen wir das in Kauf. Wird es störend, öffnet man den Stream zuerst und lädt danach den Verlauf (Doppelte fallen ohnehin über die `id` heraus).
