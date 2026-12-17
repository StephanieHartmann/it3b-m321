# Umsetzungsplan: Chat-Oberfläche

Modul M321 · Abgabe 3. Baut auf docs/spec-chat-oberflaeche.md auf. Reihenfolge: erst der
Weg vom Browser zum `chat-service` (Gateway, Compose), dann die Seite, zuerst ohne und dann
mit Live-Nachrichten, am Schluss die Neuverbindung und die Abnahme. Jede Aufgabe endet mit
einem Commit mit kurzer Begründung. Vor jedem Commit beantworten wir 2–3 Fragen zum Code
des Schritts (`.claude/rules/grill-regeln.md`).

1. **Gateway (nginx)**: `gateway/nginx.conf` mit den drei Routen: `/` liefert die
   statischen Dateien aus `web-ui/`, `/api/` und `/stream` gehen per `proxy_pass` an
   `http://chat-service:8080`. Für `/stream` zusätzlich `proxy_buffering off`,
   `proxy_http_version 1.1`, `Connection` leer und ein langer `proxy_read_timeout`.
   In `docker-compose.yml` den Dienst `gateway` (Image `nginx:alpine`, Konfiguration und
   `web-ui/` als Volume, nur lesbar) mit `ports: ["8080:80"]`, im Netz `chat-net`,
   `depends_on: chat-service`. Bis Schritt 3 reicht in `web-ui/` eine
   Platzhalter-`index.html`.
   *Warum zuerst:* Alles Weitere läuft über diesen einen Eingang. Steht er, lässt sich
   jeder Endpunkt schon mit `curl localhost:8080/api/…` und `curl -N
   localhost:8080/stream?roomId=…` prüfen, bevor es eine Zeile JavaScript gibt. So
   trennen wir Proxy-Fehler (hängender Stream, 502) sauber von Fehlern in der Seite.
   *Geprüft und korrigiert:* ohne `proxy_buffering off` bleiben Nachrichten im Puffer,
   weil der Stream nie endet ✓; `proxy_read_timeout` nur bei `/stream`, weil nur dort
   lange Stille vorkommt ✓ (präzisiert: misst die Zeit zwischen zwei Lesevorgängen, nicht
   die Gesamtdauer; ohne die Zeile verbindet der `EventSource` jede Minute neu, der Chat
   wirkt nicht tot); zwei 8080: Host-Port des Gateways gegen Port im Docker-Netz ✓
   (ergänzt: im Netz ist jeder Port erreichbar, den Schutz macht das fehlende `ports:`).
   Ergänzt gegenüber Plan: `resolver 127.0.0.11` und Adresse in Variable, damit nginx
   den `chat-service` bei jeder Anfrage neu nachschlägt.

2. **chat-service im Compose**: `chat-service/Dockerfile` und der Dienst in
   `docker-compose.yml` gibt es seit Bewertung 2. Hier ergänzen wir `expose: ["8080"]`
   und prüfen, dass es **kein** `ports:` gibt. Aufpassen bei
   `docker-compose.override.yml`: diese lokale Datei (nicht im Repo) veröffentlicht den
   Port des `chat-service` für die Arbeit aus der IDE. Für die Prüfung von S2 starten wir
   darum mit `docker compose -f docker-compose.yml up -d --build`, wie bei einem frischen
   Klon. Danach prüfen, dass kein CORS nötig ist: Platzhalterseite über `localhost:8080`
   öffnen, in der Konsole `fetch('/api/rooms?username=…')` ausführen, kein CORS-Fehler.
   *Warum hier:* Erst jetzt ist der `chat-service` nur noch über das Gateway erreichbar.
   Das ist die Netzwerk-Regel aus PLANUNG.md 2.6 (S2), und dass alles von einer Origin
   kommt, ist der Grund, warum wir kein CORS brauchen (S1). Beides wollen wir
   nachgewiesen haben, bevor die Seite darauf aufbaut.
   *Geprüft und korrigiert:* ohne `expose` weiter erreichbar, `expose` dokumentiert nur;
   `ports: "8080:8080"` kollidiert mit dem Gateway und bricht S2 ✓; `-f
   docker-compose.yml` lässt die Override-Datei weg wie ein frischer Klon ✓ (präzisiert:
   `ports: ["8080"]` dort veröffentlicht auf einem zufälligen Host-Port, also keine
   Kollision, aber S2 trotzdem rot); CORS entscheidet der Browser, er sieht nur
   `localhost:8080`, die Weiterleitung im Docker-Netz bleibt ihm verborgen ✓.
   CORS bisher mit `curl` und `Origin`-Header nachgestellt, Browser-Konsole in Schritt 3.

3. **web-ui Grundgerüst**: `index.html` (Raumliste, Nachrichtenliste, Eingabefeld,
   Senden-Knopf, Fehlerzeile), `style.css`, `app.js` mit kurzen, benannten Funktionen:
   Räume laden (`GET /api/rooms?username=…`, Platzhalter-Benutzername), Raum wählen,
   Verlauf laden (`GET /api/messages?roomId=…`), eine Nachricht **mit `textContent`**
   anzeigen, Senden (`POST /api/messages`; das Feld wird erst bei `2xx` geleert, sonst
   bleibt der Text stehen und die Fehlerzeile zeigt eine Meldung).
   *Warum vor dem Live-Teil:* Hier entsteht der Grundablauf (Laden, Anzeigen, Senden)
   ohne Nebenläufigkeit. Die Anzeige-Funktion mit `textContent` brauchen Verlauf und
   Stream gleichermassen. Steht sie richtig, ist S6 für beide Wege erledigt. S7 lässt sich
   schon prüfen, indem man den `chat-service` stoppt.
   *Geprüft und korrigiert:* `fetch` wirft nur ohne Antwort, Fehlerstatus über
   `antwort.ok` ✓; gestoppter `chat-service` → `catch` ✓ (korrigiert: unbekannte, aber
   gültige `roomId` liefert `200` mit `[]`, also keinen Fehlerfall; `!antwort.ok` z. B. bei
   `roomId=keine-uuid` → `400`); späte Antwort von Raum A unter dem Titel von B, darum
   `raumId !== aktuelleRaumId` nach dem `await` ✓; ohne `preventDefault` lädt Enter die
   Seite neu, Feld und Zustand weg, `fetch` abgebrochen ✓.
   Ergänzt gegenüber Plan: veraltete Verlaufs-Antwort verwerfen, Raumname per `textContent`.

4. **Live und Raumwechsel**: beim Wählen eines Raums einen `EventSource` auf
   `/stream?roomId=…` öffnen. Jedes `message`-Ereignis wird aus `data` als JSON gelesen
   und über dieselbe Anzeige-Funktion eingefügt. Eine Sammlung der angezeigten `id`s
   (pro Raum, beim Wechsel geleert) verhindert Doppelte. Beim Raumwechsel zuerst den
   alten `EventSource` mit `close()` schliessen, dann den neuen öffnen.
   *Warum danach:* Jetzt kommt das Zeitliche dazu. Nachrichten treffen jederzeit ein,
   auch während eines Wechsels. Weil die Anzeige aus Schritt 3 steht, betrifft dieser
   Schritt nur noch Öffnen, Schliessen und Doppelte (S3, S4).
   *Geprüft und korrigiert:* Prüfung auf Doppelte in `zeigeNachricht`, weil Verlauf und
   Stream beide dort durchlaufen ✓ (präzisiert: Verlauf → Stream überlappt bei unserer
   Reihenfolge kaum; sicher doppelt wird es beim schnellen Klick A → B → A, zwei
   Verlauf-Antworten für A, und beim Neuladen nach `CLOSED`); ohne `clear()` wäre Raum A
   beim zweiten Besuch leer ✓; eigenes `close()` + `new EventSource` verliert die
   `Last-Event-ID` und damit das Nachholen ✓.
   Ergänzt gegenüber Plan: alter Stream wird gleich zu Beginn des Wechsels geschlossen,
   `oeffneVerbindung` schliesst zusätzlich selbst; eigene Statuszeile (`CONNECTING` /
   `CLOSED`). Offen für Schritt 5: bei gestopptem `chat-service` antwortet das Gateway
   auf `/stream` mit `502`, der `EventSource` gibt dann endgültig auf (`CLOSED`).

5. **Neuverbindung und Feinschliff**: prüfen, dass der Browser nach
   `docker compose restart chat-service` selbst neu verbindet und dabei `Last-Event-ID`
   schickt (Entwicklertools, *Netzwerk*), und dass nichts fehlt und nichts doppelt
   erscheint. `onerror` nur für eine Statusanzeige nutzen (*verbinde neu …*), **nicht**
   für ein eigenes Schliessen und Neuöffnen, denn das würde die `Last-Event-ID` verlieren.
   Danach S1 bis S7 der Reihe nach an einem frischen Klon durchspielen und Abweichungen
   beheben. README: Startanleitung (`http://localhost:8080`) und Abschnitt „Stand"
   ergänzen (Gateway und Oberfläche vorhanden, Keycloak und JavaFX offen).
   *Warum am Ende:* Die Neuverbindung erledigt der Browser zusammen mit dem Nachholen aus
   Bewertung 2. Zu bauen ist hier fast nichts, aber es ist der Punkt, an dem man am
   leichtesten etwas kaputt macht (S5). Die Abnahme prüft das Ganze gegen die
   Spezifikation.
   *Geprüft und korrigiert (README-Teil):* ohne `-f` mischt Compose die lokale
   `docker-compose.override.yml` dazu, S2 wäre nur bei mir rot; ein frischer Klon hat sie
   nicht ✓; nach `CLOSED` füllt der neu geladene Verlauf die Lücke, der neue Stream startet
   bei „jetzt“ ✓ (präzisiert: `waehleRaum` leert Liste und Id-Sammlung, Doppelte entstehen
   hier gar nicht; Verlauf liefert nur die letzten 50 und nur bereits gespeicherte; mit einer
   Instanz kann während des Ausfalls ohnehin niemand senden).
   README zusätzlich nachgeführt: Stand von Stream, Tests und Raumverwaltung, Web-UI ohne
   React. Offen: S1–S7 im Browser, inkl. S5 und der `502` beim Neustart.
