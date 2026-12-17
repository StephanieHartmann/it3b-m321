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

## Umplanung (Nachtrag)

**Änderungsgrund:** Das offizielle Aufgabenblatt zu Bewertung 3 kam nach Schritt 5. Spezifikation
und Plan waren bis dahin aus dem Gesamtplan entstanden, darum fehlten Vorgaben: Namenseingabe
statt festem Platzhalter, Uhrzeit und eigen/fremd in der Anzeige, alle Räume statt nur der
eigenen, Neuverbindung ohne Zutun (S5) und automatische Tests. Die Szenarien in
docs/spec-chat-oberflaeche.md sind jetzt die acht aus dem Aufgabenblatt (S1–S8). Die Schritte
1–5 oben bleiben gültig und werden nicht umgeschrieben. Die Bezeichnungen S1–S7 darin meinen
die **alte** Szenario-Liste.

Wie bisher endet jeder Schritt mit 2–3 Fragen zum Code und einem Commit mit kurzer Begründung.

6. **Name eingeben**
   *Ziel:* Beim Öffnen erscheint nur ein Eingabefeld für den Namen. Raumliste und Chat
   erscheinen erst danach, und der eingegebene Name wird beim Senden als `sender` verwendet.
   *Warum:* S2 verlangt ausdrücklich einen eingegebenen Namen statt eines festen im Code, und
   S3 braucht zwei Fenster mit zwei verschiedenen Namen. Das geht nur, wenn der Name pro
   Fenster eingegeben wird. Zuerst, weil Schritt 7 (eigen/fremd) den Namen braucht.
   *KI-Auftrag:*
   > Setz Schritt 6 aus docs/plan-chat-oberflaeche.md um. Ersetze in web-ui/app.js die feste
   > Konstante BENUTZERNAME durch eine Namenseingabe: index.html bekommt einen ersten Bildschirm
   > mit Eingabefeld, Knopf „Weiter“ und Fehlerzeile; Raumliste und Chat sind versteckt, bis ein
   > Name eingegeben ist. Den Namen ohne Leerzeichen am Rand übernehmen, leer nicht annehmen,
   > höchstens 100 Zeichen. Er gilt für dieses Fenster bis zum Neuladen und geht beim Senden als
   > sender mit. Halt dich an CLAUDE.md, bau auf dem bestehenden app.js auf, ohne Schritt 3 und 4
   > zu brechen.
   *Test:* Seite öffnen → nur die Namenseingabe sichtbar. „Weiter“ mit leerem Feld und mit nur
   Leerzeichen → Meldung, kein Chat. Mit „Anna“ → Chat erscheint, oben „Angemeldet als Anna“.
   Nachricht senden → im Netzwerk-Tab steht im `POST` der Wert `"sender":"Anna"`. In `app.js`
   ist kein fester Name mehr (`grep lernende1 web-ui/app.js` findet nichts).
   *Geprüft und korrigiert:* ohne `trim()` gilt `"   "` als Name (Länge 3) ✓ (korrigiert:
   in der Datenbank landet er nicht, der `chat-service` lehnt einen leeren `sender` mit `400`
   ab, also scheitert jedes Senden; darum Prüfung in Client und Server); `[hidden]` verliert
   gegen eine eigene `display`-Regel, bei uns `display: grid` aus `.layout` ✓; F5 fragt neu,
   jede Variable gilt nur im eigenen Tab, `localStorage` teilen alle Tabs ✓ (ergänzt:
   `sessionStorage` wäre pro Tab und überlebte F5).
   Ergänzt gegenüber Plan: zweite Sicherung für die Länge in JavaScript (`LAENGSTER_NAME`).
   Bis Schritt 8 sieht ein neuer Name keine Räume (Liste nach Mitgliedschaft).

7. **Uhrzeit und eigen/fremd**
   *Ziel:* Jede Nachricht zeigt Absender und Uhrzeit (`HH:MM` in Ortszeit), eigene Nachrichten
   stehen rechts und haben eine andere Farbe.
   *Warum:* S2 verlangt Absender **und** Uhrzeit, S3 die Unterscheidung „auf einen Blick“.
   Beides gehört in `zeigeNachricht`, weil Verlauf und Stream dort durchlaufen. Eine Änderung
   an einer Stelle wirkt so für beide Wege.
   *KI-Auftrag:*
   > Setz Schritt 7 aus docs/plan-chat-oberflaeche.md um. In zeigeNachricht zusätzlich die
   > Uhrzeit aus sentAt als HH:MM in Ortszeit anzeigen (eigene kleine Funktion für die
   > Umwandlung), weiterhin alles mit textContent. Ist der Absender gleich dem eingegebenen
   > Namen, bekommt der Eintrag eine CSS-Klasse für eigene Nachrichten: rechts ausgerichtet,
   > andere Hintergrundfarbe. Lange Wörter müssen weiter umbrechen. Halt dich an CLAUDE.md.
   *Test:* Raum mit Demo-Daten wählen → jede Zeile mit Absender und Uhrzeit, älteste oben; die
   Uhrzeiten entsprechen den Minuten aus `db/02-demo-data.sql` (Ortszeit, nicht UTC). Als
   „lernende1“ eingeben → deren Demo-Nachricht steht rechts und farbig, die anderen links.
   2000 Zeichen ohne Leerzeichen senden → bricht in der Blase um, keine waagrechte
   Bildlaufleiste.
   *Geprüft und korrigiert:* zwei Fenster als „Anna“ → fremde Nachricht erscheint als eigene,
   ohne Login nicht unterscheidbar ✓; eigen/fremd in `baueNachrichtenEintrag`, weil die eigene
   Nachricht über den Stream zurückkommt ✓ (ergänzt: auch frühere eigene Nachrichten aus dem
   Verlauf laufen nicht durch `sendeNachricht`); UTC ist eindeutig, vergleichbar und
   sortierbar, jeder Browser rechnet in seine Zone um ✓.
   Ergänzt gegenüber Plan: Aufbau des Eintrags in eigene Funktion `baueNachrichtenEintrag`;
   `overflow-wrap: anywhere` (nicht `break-word`) wegen der Flex-Spalte.
   Übung: `formatiereUhrzeit` (TODO Übung, bis dahin `--:--`).

8. **Alle Räume**
   *Ziel:* Neuer Endpunkt `GET /api/rooms/all` im `chat-service`, ein zweiter Demo-Raum in
   `db/02-demo-data.sql`, und die Seite listet alle Räume.
   *Warum:* Ein frisch eingegebener Name ist nirgends Mitglied, `GET /api/rooms?username=…`
   liefert ihm nichts. Laut Aufgabenblatt soll aber jeder Name jeden Raum betreten können
   (Begründung in der Spec, Abschnitt 3). S4 braucht dazu zwei Räume schon im frischen Klon.
   Der bestehende Endpunkt bleibt, damit nichts bricht.
   *KI-Auftrag:*
   > Setz Schritt 8 aus docs/plan-chat-oberflaeche.md um. Im chat-service: RoomRepository
   > bekommt eine Abfrage für alle Räume (sortiert wie die bestehende), RoomService und
   > RoomController je eine Methode für GET /api/rooms/all, mit Swagger-Doku und Kommentaren
   > nach CLAUDE.md, und ein Test dazu. Den bestehenden GET /api/rooms?username=… nicht
   > ändern. In db/02-demo-data.sql einen zweiten Raum mit zwei, drei Nachrichten ergänzen.
   > In web-ui/app.js die Räume über /api/rooms/all laden.
   *Test:* `mvn clean test` grün. Die Demo-Daten laufen nur beim **ersten** Start mit leerem
   Volume, darum `docker compose -f docker-compose.yml down -v` und danach
   `up -d --build`. `curl localhost:8080/api/rooms/all` → beide Demo-Räume.
   `curl "localhost:8080/api/rooms?username=lernende1"` antwortet wie bisher. Auf der Seite
   mit einem neuen Namen („Carla“) erscheinen beide Räume.
   *Geprüft und korrigiert:* ohne `-v` bleibt das Volume, Init-Skripte laufen nicht erneut,
   „Projekt“ entstünde nie ✓; neuer Endpunkt statt den alten ändern, sonst bräche dessen
   Bedeutung, Tests und später JavaFX ✓ (ergänzt: ohne `WHERE`, aber mit `JOIN room_member`
   käme jeder Raum so oft wie er Mitglieder hat, ein Raum ohne Mitglieder gar nicht);
   feste Anzahl im Test hängt von den Räumen anderer Tests in der geteilten Datenbank ab,
   darum Suche nach der eigenen Id ✓.
   Ergebnis: `mvn clean test` 39 Tests grün; nach `down -v` / `up` liefert
   `/api/rooms/all` beide Demo-Räume, `/api/rooms?username=lernende1` unverändert.

9. **Tests**
   *Ziel:* Automatische Tests für die Oberfläche mit `node:test` (in Node eingebaut) und
   `jsdom` (eine Browser-Nachbildung für Node), ausgeführt in einem kleinen Docker-Container.
   Mindestens ein Test für S6 und einer für S5, grün in einem Lauf, der Befehl steht im README.
   *Warum:* Das Aufgabenblatt verlangt Tests, und die Oberfläche hat keinen Build und kein npm.
   Darum laufen die Werkzeuge nur im Container. Lokal entsteht kein `node_modules`, das ins
   Repo rutschen könnte (S8). Die Tests laden die echte `index.html` und `app.js` in `jsdom`
   und ersetzen nur `fetch` und `EventSource` durch Attrappen. So prüfen sie genau den Code,
   der ausgeliefert wird, ohne laufenden `chat-service`.
   *KI-Auftrag:*
   > Setz Schritt 9 aus docs/plan-chat-oberflaeche.md um. Lege web-ui/test/ an mit einem
   > Dockerfile (node:22-alpine, jsdom wird im Image installiert, nicht im gemounteten Ordner)
   > und Testdateien für node:test. Die Tests laden index.html und app.js in jsdom, mit
   > Attrappen für fetch und EventSource. Mindestens: S6 — eine Nachricht
   > <img src=x onerror=alert(1)> erscheint als Text und erzeugt kein img-Element; eine leere
   > Nachricht löst keinen POST aus. S5 — nach einem Abbruch zeigt die Statuszeile die
   > Unterbrechung; nach der Neuverbindung (auch nach CLOSED) erscheinen die verpassten
   > Nachrichten genau einmal. node_modules/ in .gitignore. Ein Befehl für den ganzen Lauf
   > ins README. Testcode ebenfalls nach CLAUDE.md.
   *Test:* `docker build -t m321-web-ui-test web-ui/test` und `docker run --rm -v
   "$(pwd)/web-ui:/app:ro" m321-web-ui-test` (genauer Befehl dann im README) → alle Tests
   grün in einem Lauf. Gegenprobe: in `zeigeNachricht` testweise `innerHTML` statt
   `textContent` → der S6-Test wird rot. `git status` zeigt kein `node_modules`.
   *Geprüft und korrigiert:* Attrappen vor `app.js` einsetzen ✓ (korrigiert: seit Schritt 6
   ruft `app.js` beim Laden nichts auf, und `fetch` wird erst beim Aufruf gesucht; die
   Reihenfolge schützt für Code, der sofort lädt, wie `starteSeite` bis Schritt 5);
   `setTimeout`-Ersatz ✓ (korrigiert: er läuft nicht sofort, sondern der Test ruft ihn auf,
   wann er will, um vorher den Zustand während des Ausfalls zu prüfen und `seite.verlauf` zu
   ändern; mit echtem `setTimeout` wäre der Test rot, nicht nur langsam); `alarme` allein
   beweist nichts, weil jsdom keine Bilder lädt, erst „kein `<img>`“ ✓.
   Ergebnis: 10 Tests grün (5 × S6, 5 × S5, darunter Raumwechsel während der Wartezeit und
   gescheiterter Neuversuch). Gegenprobe mit `innerHTML` → genau die 2 S6-Tests rot.
   Abweichung vom Plan: Code wird ins Image kopiert statt eingehängt, damit derselbe Befehl
   in jeder Shell unter Windows läuft. README: Abschnitt Tests, Absatz zu Namen und Demo-Räumen
   und „Stand“ nachgeführt.

10. **Neuverbindung nach `CLOSED`** *(zusätzlich vorgeschlagen, nicht aus dem Auftrag;
    umsetzen **vor** Schritt 9, weil dessen S5-Test sie prüft)*
    *Ziel:* Gibt der Browser die Verbindung auf (`readyState` `CLOSED`), verbindet die Seite
    nach ein paar Sekunden selbst neu: Verlauf laden, ohne die Liste zu leeren, und neuen
    Stream öffnen. Doppelte fallen über die `id` heraus.
    *Warum:* Bei gestopptem `chat-service` antwortet das Gateway auf `/stream` mit `502`
    (gemessen in Schritt 4). Bei einer solchen Antwort gibt `EventSource` laut Standard
    endgültig auf. Bei `docker compose restart chat-service` ist das wahrscheinlich, und S5
    verlangt ausdrücklich „verbindet sich selbst neu“. Solange der Browser es selbst versucht
    (`CONNECTING`), greift die Seite weiterhin nicht ein, weil sonst `Last-Event-ID`
    verloren ginge.
    *KI-Auftrag:*
    > Setz Schritt 10 aus docs/plan-chat-oberflaeche.md um. In meldeVerbindungsproblem: bei
    > CLOSED die Statuszeile auf „verbinde neu …“ setzen und nach einigen Sekunden (setTimeout)
    > den Verlauf des aktuellen Raums neu laden, ohne Liste und Id-Sammlung zu leeren, und
    > danach einen neuen Stream öffnen. Nur wenn der Raum inzwischen nicht gewechselt wurde.
    > Bei CONNECTING weiterhin nur anzeigen. Halt dich an CLAUDE.md.
    *Test:* Raum offen, `docker compose -f docker-compose.yml restart chat-service` → die
    Statuszeile zeigt die Unterbrechung, nach dem Neustart verschwindet sie ohne Klick. Danach
    aus einem zweiten Fenster senden → erscheint live. Im Netzwerk-Tab danach genau ein offener
    `/stream`.
    *Geprüft und korrigiert:* Raumwechsel während der Wartezeit ✓ (korrigiert: der Schutz ist
    `abgebrocheneVerbindung !== aktuelleVerbindung`, jeder Wechsel ersetzt die Verbindung; die
    Kopie `raumId` ist damit nicht nötig, bleibt nur zur Lesbarkeit); Liste nicht leeren, sonst
    „Ruckeln“, Doppelte fallen über `angezeigteIds` heraus ✓; verpasste Nachrichten kommen aus
    dem neu geladenen Verlauf, Grenze 50 ✓ (ergänzt: nur was der `batch-writer` schon
    gespeichert hat).
    Messung mit Nodes `EventSource` am Gateway bei `restart chat-service`: `open` → nach 15,4 s
    `CONNECTING` → nach 18,4 s `CLOSED` (`502`); Voraussetzung bestätigt. Der Abbruch kommt
    erst nach etwa 15 s, weil Spring „graceful“ auf den nie endenden Stream wartet, bis Docker
    nach 10 s hart beendet. Nicht geändert, S5 nennt keine Zeit.
    Code selbst noch nicht automatisch geprüft (braucht DOM): Schritt 9.
