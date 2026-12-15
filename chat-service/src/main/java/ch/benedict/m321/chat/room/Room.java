package ch.benedict.m321.chat.room;

import java.time.Instant;
import java.util.UUID;

/**
 * Ein Chat-Raum, so wie er in der Tabelle room steht. Es gibt dieses record, damit Repository,
 * Service und spaeter der Controller einen Raum als ein Objekt herumreichen koennen statt als
 * vier lose Werte. Wie bei Message erzeugt Java Konstruktor, Lesemethoden und equals() selbst.
 */
public record Room(

        // Eindeutige ID des Raums. Wie bei den Nachrichten vergibt sie der chat-service, nicht
        // die Datenbank.
        UUID id,

        // Anzeigename, den der Ersteller vergeben hat, z. B. "Projekt".
        String name,

        // Benutzername der Person, die den Raum angelegt hat. Bis Keycloak kommt (Phase 7) ist
        // das ein Platzhalter, den der Client selbst mitschickt.
        String createdBy,

        // Zeitpunkt, an dem der Raum angelegt wurde.
        Instant createdAt) {
}
