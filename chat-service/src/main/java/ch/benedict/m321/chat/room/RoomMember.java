package ch.benedict.m321.chat.room;

import java.time.Instant;
import java.util.UUID;

/**
 * Eine Mitgliedschaft: Person X darf in Raum Y senden und lesen. Entspricht einer Zeile der
 * Tabelle room_member. Es gibt dieses record, weil wir festhalten wollen, wer in welchem Raum
 * ist - Keycloak weiss nur, WER jemand ist, nicht WO er mitlesen darf (PLANUNG.md, Abschnitt 3).
 */
public record RoomMember(

        // Der Raum, zu dem die Mitgliedschaft gehoert. Zeigt auf die id-Spalte der Tabelle room.
        UUID roomId,

        // Benutzername des Mitglieds. Er wird nicht gegen Keycloak geprueft (offener Punkt 5).
        String username,

        // Wer diese Person eingeladen hat. Beim Ersteller eines Raums ist das er selbst.
        String invitedBy,

        // Zeitpunkt, ab dem die Person Mitglied ist. Weil es keine Einladung zum Annehmen gibt,
        // ist das zugleich der Zeitpunkt der Einladung.
        Instant joinedAt) {
}
