package ch.benedict.m321.chat.room;

import io.swagger.v3.oas.annotations.media.Schema;

/**
 * Was der Client beim Anlegen eines Raums mitschickt - der JSON-Koerper von POST /api/rooms.
 *
 * Bewusst nicht dasselbe wie Room: id und createdAt vergibt der Server (im RoomService), damit
 * kein Client eine fremde ID oder einen erfundenen Zeitpunkt unterschieben kann - dieselbe
 * Ueberlegung wie bei NewMessage und Message.
 */
public record NewRoom(

        // Der Anzeigename des Raums.
        @Schema(description = "Anzeigename des Raums (hoechstens 100 Zeichen)", example = "Projekt")
        String name,

        // PLATZHALTER bis Keycloak angebunden ist (Gesamtplan Phase 7). Danach kommt der
        // Ersteller aus dem Login-Token und dieses Feld faellt weg.
        @Schema(description = "PLATZHALTER bis Keycloak da ist: Benutzername des Erstellers. "
                            + "Danach kommt er aus dem Token und dieses Feld faellt ersatzlos weg.",
                example = "lernende1")
        String username) {
}
