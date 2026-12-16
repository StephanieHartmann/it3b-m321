# Umsetzungsplan: Raumverwaltung

Modul M321 · Phase 6. Baut auf docs/spec-raumverwaltung.md auf. Reihenfolge:
erst die Datenbankschicht, dann die Endpunkte, dann die Mitgliedsprüfung an den
bestehenden Nachrichten-Endpunkten. Testgetrieben: zu jedem Schritt zuerst der Test,
der scheitert, dann der Code, der ihn grün macht. Jede Aufgabe endet mit einem Commit
mit kurzer Begründung.

1. **Paket `room` mit Datenbankzugriff** — im `chat-service` die Records `Room`
   (`id`, `name`, `createdBy`, `createdAt`) und `RoomMember` (`roomId`, `username`,
   `invitedBy`, `joinedAt`); dazu `RoomRepository` mit `JdbcTemplate` und genau fünf
   Methoden: Raum anlegen, Mitglied eintragen, Räume eines Benutzers lesen (über
   `room_member`), Mitgliedschaft prüfen (eine Abfrage, liefert `true`/`false`) und
   Raum löschen. Das Löschen läuft in **einer** Transaktion (`@Transactional`) in der
   Reihenfolge `message` → `room_member` → `room`; die Anzahl gelöschter Räume (0 oder 1)
   sagt dem Aufrufer, ob es den Raum gab.
   *Warum zuerst:* alles andere – Endpunkte und Mitgliedsprüfung – baut auf diesen
   Abfragen auf. Die Lösch-Reihenfolge ist die heikelste Stelle (Fremdschlüssel ohne
   `ON DELETE CASCADE`, S7) und soll früh feststehen, nicht erst im Controller.
   *Geprüft und korrigiert:* Rollback bei Fehler im zweiten DELETE → alle Nachrichten
   bleiben ✓ (ergänzt: Rollback nur bei unchecked Exceptions, `DataAccessException` ist
   eine); `COUNT(*)` liefert immer eine Zeile, max. 1 wegen Primärschlüssel ✓; Raum
   zuerst löschen → FK-Fehler, merkt `deleteRoomRemovesMessagesMembersAndRoom` ✓
   (präzisiert: scheitert an der Exception, nicht am Assert).

2. **`RoomService` und `RoomController`** — `RoomService` legt einen Raum an und trägt
   den Ersteller im selben Schritt als Mitglied ein (eine Transaktion, S3); beim Einladen
   und Löschen prüft er, ob der Raum existiert, sonst `404`. `RoomController` bietet
   `POST /api/rooms` (`201` mit dem Raum), `POST /api/rooms/{id}/members` (`201`),
   `GET /api/rooms?username=…` und `DELETE /api/rooms/{id}` (`204`). Request-Records
   `NewRoom` und `NewMember`. Swagger-Doku mit Beispielwerten, Statuscodes und dem
   Hinweis, dass alle Benutzernamen Platzhalter bis Phase 7 sind.
   *Warum danach:* jetzt sind Räume über HTTP anlegbar und einladbar – Voraussetzung,
   damit die Mitgliedsprüfung in Schritt 3 überhaupt etwas zu prüfen hat. Die Regel
   «Ersteller ist Mitglied» gehört in den Service, weil sie zwei Schreibvorgänge
   zusammenhält.
   *Geprüft und korrigiert:* `@Transactional` nur auf `createRoom`, weil zwei
   zusammengehörige Schreibvorgänge (sonst Raum ohne Mitglied), einzelnes INSERT ist
   atomar ✓ (erster Anlauf ohne Begründung, nachgebessert); 201 = gespeichert, 202 =
   nur an RabbitMQ übergeben ✓; ohne `roomExists` FK-Fehler → 500 statt 404 ✓
   (ergänzt: Prüfen und Einfügen sind getrennt, Race Condition bleibt möglich).

3. **Mitgliedsprüfung beim Senden und Lesen** — `MessageService` fragt vor dem
   Publizieren bzw. vor dem Lesen `RoomRepository` nach der Mitgliedschaft; ist die
   Person kein Mitglied, antwortet `MessageController` mit `403`, ohne dass publiziert
   oder gelesen wird. `GET /api/messages` bekommt dafür den Platzhalter-Parameter
   `username`. Bestehende Tests (`MessageControllerTest` und die Integrationstests aus
   der Live-Zustellung) anpassen: der Parameter `username` kommt dazu, und die
   Testdaten brauchen eine Mitgliedschaft.
   *Warum hier:* erst jetzt gibt es Mitgliedschaften, gegen die geprüft werden kann.
   Die Prüfung steht **vor** dem Publizieren, damit eine abgelehnte Nachricht nie im
   Broker landet (S5) – sonst würde sie trotzdem live zugestellt und gespeichert.

4. **Tests mit Testcontainers (PostgreSQL)** — Integrationstests gegen eine echte
   Datenbank mit `db/01-schema.sql`: Ersteller ist Mitglied (S3), Eingeladener darf
   sofort senden und lesen (S4), Nicht-Mitglied bekommt `403` und nichts wird
   publiziert (S5), `GET /api/rooms` zeigt nur eigene Räume (S6), nach `DELETE` keine
   Nachrichten und Mitglieder mehr und kein FK-Fehler, unbekannter Raum `404` (S7).
   `mvn clean test` grün (S1).
   *Warum jetzt:* die Lösch-Reihenfolge und die Fremdschlüssel lassen sich nur gegen
   ein echtes PostgreSQL prüfen – ein Mock würde einen FK-Fehler nie melden.

5. **Abgabe feinschleifen** — in Swagger bei `POST /api/rooms/{id}/members` den Hinweis
   zu offenem Punkt 5 ergänzen (Name wird nicht gegen Keycloak geprüft, S8); in
   PLANUNG.md die offenen Punkte 5 und 10 mit der getroffenen Entscheidung nachführen;
   README-Abschnitt „Stand" ergänzen; danach S1 bis S9 der Reihe nach durchspielen und
   Abweichungen beheben.
   *Warum am Ende:* prüft das Ganze gegen die Abnahmekriterien der Spezifikation und
   hält fest, was bewusst offen bleibt (Raum verlassen, Mitglied entfernen, `/stream`
   ohne Prüfung).
