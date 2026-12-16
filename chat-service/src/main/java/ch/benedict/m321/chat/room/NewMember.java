package ch.benedict.m321.chat.room;

import io.swagger.v3.oas.annotations.media.Schema;

/**
 * Was der Client beim Einladen mitschickt - der JSON-Koerper von POST /api/rooms/{id}/members.
 * Den Raum nennt der Pfad, den Zeitpunkt setzt der Server. Beide Felder hier sind Platzhalter,
 * solange Keycloak nicht angebunden ist.
 */
public record NewMember(

        // Wer eingeladen wird. Der Name wird NICHT gegen Keycloak geprueft (offener Punkt 5):
        // ein Tippfehler legt eine Mitgliedschaft fuer jemanden an, den es nicht gibt.
        @Schema(description = "Benutzername der eingeladenen Person. Wird NICHT gegen Keycloak "
                            + "geprueft (bekannte Einschraenkung, offener Punkt 5).",
                example = "lernende2")
        String username,

        // PLATZHALTER bis Keycloak (Phase 7): Danach ist die einladende Person die angemeldete
        // Person aus dem Token.
        @Schema(description = "PLATZHALTER bis Keycloak da ist: Benutzername der einladenden "
                            + "Person. Danach kommt er aus dem Token und dieses Feld faellt weg.",
                example = "lernende1")
        String invitedBy) {
}
