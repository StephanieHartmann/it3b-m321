# M321 — Chat-App (Klasse IT3b)

Lernprojekt zum Modul **M321 Verteilte Systeme / Microservices**. Wir bauen gemeinsam eine
Chat-Anwendung aus mehreren Services, die über eine Message Queue miteinander reden und mit
docker-compose gestartet werden.

## Für Lernende: so startest du

1. Dieses Repository **forken** (Button «Fork» oben rechts).
2. Deinen Fork klonen:
   ```bash
   git clone https://github.com/<dein-benutzername>/it3b-m321.git
   cd it3b-m321
   ```
3. Voraussetzungen installieren: **Java 21**, **Maven**, **Docker Desktop**, **Git**.
4. Die Planung lesen (siehe unten) — erst verstehen, dann programmieren.

Alle Aufgaben werden in **deinem Fork** gelöst. Das Original-Repository bleibt die Referenz.

## Chat-Oberfläche starten

1. Einmalig die Zugangsdaten anlegen: `.env.example` nach `.env` kopieren.
   ```bash
   cp .env.example .env
   ```
2. Port 8080 muss frei sein, das Gateway braucht ihn. Belegt ihn ein anderer Container
   (z. B. `wordpress` aus einem anderen Projekt), diesen zuerst stoppen:
   ```bash
   docker stop wordpress
   ```
3. Alle Dienste bauen und starten:
   ```bash
   docker compose -f docker-compose.yml up -d --build
   ```
   `-f docker-compose.yml` nimmt nur die Datei aus dem Repo. Eine lokale
   `docker-compose.override.yml` (für die Arbeit aus der IDE) bleibt damit aussen vor, und
   wie bei einem frischen Klon hat nur das Gateway einen offenen Port.
4. Im Browser **http://localhost:8080** öffnen.

Die Seite zeigt die Räume des Platzhalter-Benutzers `lernende1` (fest in `web-ui/app.js`,
bis es das Login gibt). Hat er noch keinen Raum, legt man einen über die API an, zum Beispiel:
```bash
curl -H "Content-Type: application/json" -d '{"name":"Klasse IT3b","username":"lernende1"}' http://localhost:8080/api/rooms
```

## Was gebaut wird

| Baustein | Technologie | Aufgabe |
|---|---|---|
| chat-service | Spring Boot 3, Java 21 | REST-API, liefert Nachrichten live per SSE, prüft das Login-Token |
| batch-service | Spring Boot 3, Java 21 | Einziger Schreiber in die Datenbank, speichert Nachrichten gebündelt |
| gateway | nginx | Einziger nach aussen offener Port, Reverse Proxy |
| keycloak | Keycloak | Login (OIDC) |
| rabbitmq | RabbitMQ | Message Queue zwischen den Services |
| postgres | PostgreSQL | Speichert den Chat-Verlauf |
| Web-UI | HTML, CSS, JavaScript (ohne Framework) | Browser-Client |
| Desktop-UI | JavaFX | Zweiter Client gegen dieselbe API |

Alles unterhalb des Gateways läuft in einem internen Docker-Netzwerk und ist von aussen nicht
erreichbar.

## Dokumente

- [`PLANUNG.md`](PLANUNG.md) — Stack, Architektur, Nachrichtenfluss, Datenmodell, offene Punkte.
  Das ist die Grundlage für alles Weitere.
- [`docs/design/2026-08-28-chat-app-architektur.html`](docs/design/2026-08-28-chat-app-architektur.html)
  — grafische Fassung der Architekturdiagramme, lokal im Browser öffnen (funktioniert ohne Internet).
- [`docs/plan/2026-09-04-chat-service-bootstrap.md`](docs/plan/2026-09-04-chat-service-bootstrap.md)
  — Schritt-für-Schritt-Plan für den ersten Service: Projekt anlegen, Datenbank und Broker
  anbinden, Nachrichten lesen und senden. Jeder Schritt mit Test.
- [`CLAUDE.md`](CLAUDE.md) — Codestil-Regeln für dieses Projekt. Gelten auch für dich.
- `docs/skizze-architektur.heic` — die Handskizze aus dem Unterricht, von der die Planung ausgeht.

## Codestil, kurz

Der Massstab ist: **kann eine lernende Person jede Zeile vorlesen und sagen, was sie tut?**

- Eine Anweisung pro Zeile, Zwischenresultate in benannte Variablen.
- `for`-Schleife statt Stream, `if` statt verschachteltem Ternary.
- Sprechende Namen in ganzen Wörtern.
- Über jeder Methode ein bis zwei Sätze: was sie tut und warum es sie gibt.
- Kommentare auf Deutsch, als Erklärung an eine Mitlernende.

Die vollständigen Regeln stehen in [`CLAUDE.md`](CLAUDE.md).

## Stand

| Baustein | Stand |
|---|---|
| Postgres, RabbitMQ, docker-compose | vorhanden |
| `chat-service`: REST (`/api/messages`) | vorhanden |
| `batch-writer`: Bündeln, `chat.dlq`, Testcontainers-Tests | vorhanden |
| `chat-service`: `GET /stream`, Instanz-Queue, Nachholen mit `Last-Event-ID` | vorhanden |
| `chat-service`: Integrationstests mit Testcontainers (Verteilung, Neuverbindung) | vorhanden |
| `chat-service`: Raumverwaltung (`/api/rooms`) | vorhanden |
| Gateway (nginx): einziger offener Port 8080, Routen `/`, `/api`, `/stream` | vorhanden |
| Chat-Oberfläche (`web-ui/`): Räume, Verlauf, Live-Nachrichten, Senden | vorhanden, Abnahme S1–S7 im Browser offen |
| Keycloak / Login (Benutzername ist bis dahin ein Platzhalter) | offen |
| Mitgliedsprüfung auf `/stream` | offen |
| JavaFX-Client | offen |
