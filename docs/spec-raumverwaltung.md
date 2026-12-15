# Spezifikation — Raumverwaltung

## Zweck

Bisher darf jede Person in jeden Raum schreiben und aus jedem Raum lesen, solange sie die `roomId` kennt. Die Raumverwaltung legt fest, **wer in welchem Raum mitmachen darf**: Räume werden angelegt, Personen per Benutzername eingeladen, und `POST`/`GET /api/messages` lassen nur noch Mitglieder durch. Die Tabellen `room` und `room_member` gibt es schon (`db/01-schema.sql`); diese Abgabe macht sie über die REST-Schnittstelle des `chat-service` nutzbar. Die Raumverwaltung schreibt **direkt** in die Datenbank, ohne Queue und ohne Bündeln (PLANUNG.md, Abschnitt 2.1). Der Speicherweg der Nachrichten (`batch-writer`) und der Anzeigeweg (`GET /stream`) bleiben unverändert.

## 1. Vertrag

**Platzhalter für den Benutzernamen:** Solange Keycloak nicht angebunden ist (Phase 7), kommt der Benutzername vom Client — im Request-Body oder als Query-Parameter `username`. Das ist in der Swagger-Doku jedes Endpunkts ausdrücklich als Platzhalter markiert. `created_by` (Raum) und `invited_by` (Mitgliedschaft) werden genauso aus diesem Platzhalter befüllt. In Phase 7 ersetzt der Claim `preferred_username` aus dem Token alle diese Felder.

**`POST /api/rooms`** — legt einen Raum an.
- Body: `name` (Text), `username` (Text, Platzhalter für den Ersteller)
- Antwort: `201 Created` mit dem Raum als JSON: `id` (UUID), `name`, `createdBy`, `createdAt`
- Der Ersteller wird **im selben Schritt** als Mitglied eingetragen.

**`POST /api/rooms/{id}/members`** — lädt eine Person per Benutzername ein.
- Body: `username` (Text, wer eingeladen wird), `invitedBy` (Text, Platzhalter für die einladende Person)
- Antwort: `201 Created` mit der Mitgliedschaft: `roomId`, `username`, `invitedBy`, `joinedAt`
- Raum unbekannt → `404 Not Found`

**`GET /api/rooms?username=…`** — listet die Räume eines Benutzers.
- Antwort: `200 OK` mit einer Liste von Räumen (gleiches Format wie oben), **nur** die Räume, in denen dieser Benutzer Mitglied ist. Keine Mitgliedschaft → leere Liste.

**`DELETE /api/rooms/{id}`** — löscht einen Raum samt Inhalt.
- Antwort: `204 No Content`
- Raum unbekannt → `404 Not Found`

**`POST /api/messages`** (bestehend) — unverändertes Format; neu wird vorher geprüft, ob `sender` Mitglied von `roomId` ist.

**`GET /api/messages?roomId=…&username=…`** (bestehend, erweitert) — neuer Pflicht-Parameter `username` (Platzhalter für die lesende Person); vorher wird geprüft, ob sie Mitglied von `roomId` ist.

**Woher ich das weiss:** Alle vier Raum-Endpunkte und der erweiterte Parameter erscheinen in Swagger (`/swagger-ui.html`) mit Beispielwerten, Statuscodes und dem Platzhalter-Hinweis.

## 2. Verhalten

**Normalfall:** Anna legt per `POST /api/rooms` den Raum «Projekt» an und ist damit sofort Mitglied. Sie lädt Ben per `POST /api/rooms/{id}/members` ein; Ben ist **sofort** Mitglied — es gibt keine Einladung zum Annehmen (PLANUNG.md, Abschnitt 3). Ben sieht den Raum in `GET /api/rooms?username=ben` und darf darin senden und lesen. Carla, die nicht eingeladen wurde, bekommt beim Senden und Lesen `403 Forbidden`.

**Mitgliedsprüfung:** `POST /api/messages` und `GET /api/messages` prüfen mit **einer** Abfrage auf `room_member`, ob der Benutzername in diesem Raum Mitglied ist. Ist er es nicht, antwortet der `chat-service` mit `403 Forbidden`, **bevor etwas passiert**: beim Senden wird nichts auf den Exchange publiziert, beim Lesen wird kein Verlauf abgefragt.

**Raum löschen** (offener Punkt 10, hiermit entschieden): `DELETE /api/rooms/{id}` löscht den Raum **explizit in einer Transaktion**, in fester Reihenfolge:
1. alle Nachrichten des Raums (`message`)
2. alle Mitgliedschaften des Raums (`room_member`)
3. den Raum selbst (`room`)

Die Reihenfolge folgt den Fremdschlüsseln: `message.room_id` und `room_member.room_id` zeigen auf `room.id`, also muss der Raum zuletzt weg. Schlägt ein Schritt fehl, wird die ganze Transaktion zurückgerollt — es bleibt nie ein halb gelöschter Raum zurück.

*Entwurfsgedanke:* Bewusst **kein** `ON DELETE CASCADE` im Schema. Beim expliziten Löschen steht im Code, was alles verschwindet und in welcher Reihenfolge — das lässt sich lesen, testen und im Gespräch erklären. Ein Cascade würde dasselbe unsichtbar in der Datenbank erledigen, und ein versehentliches `DELETE FROM room` würde ohne Rückfrage den ganzen Verlauf mitnehmen.

**Eingeladener Benutzername** (offener Punkt 5): Der Name wird **nicht** gegen Keycloak geprüft. Ein Tippfehler legt eine Mitgliedschaft für jemanden an, den es nicht gibt — harmlos, aber unschön. Diese bekannte Einschränkung steht in der Swagger-Doku von `POST /api/rooms/{id}/members`.

**Doppelte Einladung:** Der zusammengesetzte Schlüssel (`room_id`, `username`) verhindert, dass dieselbe Person zweimal im selben Raum steht.

- **S1** — `mvn clean test` läuft in einem Lauf grün, mit echtem PostgreSQL (Testcontainers).
- **S2** — Frischer Klon mit `.env` aus `.env.example`, `docker compose up -d --build`: alle Dienste laufen, kein Dienst ausser dem Gateway veröffentlicht einen Port.
- **S3** — Nach `POST /api/rooms` ist der Ersteller Mitglied des neuen Raums. *Grund:* Raum anlegen und Ersteller eintragen geschehen im selben Schritt.
- **S4** — Ein eingeladener Benutzer darf **sofort** im Raum senden und lesen. *Grund:* einladen = Mitglied, ohne Bestätigungsschritt.
- **S5** — Ein Nicht-Mitglied erhält beim Senden und beim Lesen `403`; beim Senden landet nichts im Broker. *Grund:* die Mitgliedsprüfung läuft vor dem Publizieren bzw. Lesen.
- **S6** — `GET /api/rooms?username=…` zeigt nur die Räume, in denen dieser Benutzer Mitglied ist. *Grund:* die Abfrage geht über `room_member`, nicht über alle Räume.
- **S7** — Nach `DELETE /api/rooms/{id}` gibt es zu diesem Raum keine Nachrichten und keine Mitgliedschaften mehr; das Löschen scheitert nicht an einem Fremdschlüssel. *Grund:* Löschen in einer Transaktion, in der Reihenfolge Nachrichten → Mitglieder → Raum.
- **S8** — Ein eingeladener Benutzername wird **nicht** gegen Keycloak geprüft; die Einschränkung ist in Swagger vermerkt. *Grund:* bewusste Entscheidung zu offenem Punkt 5.
- **S9** — Der Quelltext von `chat-service` hält sich an `CLAUDE.md`; `.env` ist nicht im Repo.

## 3. Ausserhalb dieser Abgabe

- **Raum verlassen** und **einzelnes Mitglied entfernen** (Rest von offenem Punkt 10) — kommt später.
- **Rollen** (z. B. nur `moderator` darf einladen oder löschen, offener Punkt 11) — vorerst darf jede Anfrage einladen und löschen.
- **Der Live-Stream `GET /stream` bleibt unverändert** — er prüft in dieser Abgabe keine Mitgliedschaft.
- **Prüfung gegen Keycloak** — sowohl der Platzhalter-Benutzername als auch der eingeladene Name werden erst in Phase 7 bzw. später echt geprüft.

## 4. Abnahmekriterien

| Nr | Kriterium (bestanden, wenn …) | Gemessen mit |
|----|-------------------------------|--------------|
| S1 | `mvn clean test` ist grün (ein Lauf) | `mvn clean test` im Wurzelverzeichnis |
| S2 | alle Dienste laufen, nur das Gateway veröffentlicht einen Port | `cp .env.example .env && docker compose up -d --build`, dann `docker compose ps` |
| S3 | Ersteller steht in `room_member` des neuen Raums, Antwort `201` mit dem Raum | `POST /api/rooms` als `anna`; `GET /api/rooms?username=anna`; Test gegen Testcontainers-Postgres |
| S4 | eingeladener Benutzer sendet und liest sofort erfolgreich | `POST /api/rooms/{id}/members` mit `ben`, dann `POST`/`GET /api/messages` als `ben` |
| S5 | Nicht-Mitglied erhält `403` beim Senden und Lesen, nichts im Broker | `POST`/`GET /api/messages` als `carla`; Test prüft, dass nicht publiziert wurde |
| S6 | Liste enthält nur Räume mit Mitgliedschaft | zwei Räume anlegen, nur in einen einladen, `GET /api/rooms?username=ben` |
| S7 | nach `DELETE` 0 Nachrichten und 0 Mitglieder zum Raum, kein FK-Fehler; unbekannter Raum → `404` | Raum mit Nachrichten und Mitgliedern löschen, `SELECT count(*)` auf `message` und `room_member` |
| S8 | unbekannter Name wird ohne Prüfung eingetragen; Hinweis in Swagger | `POST /api/rooms/{id}/members` mit einem erfundenen Namen; Swagger-UI ansehen |
| S9 | `CLAUDE.md` eingehalten, `.env` nicht im Repo | Code-Review; `grep -r ".stream(" chat-service/src`; `git ls-files \| grep .env` |
