package ch.benedict.m321.chat.room;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/**
 * Liest und schreibt Raeume und Mitgliedschaften in der Datenbank.
 *
 * Anders als das MessageRepository darf diese Klasse auch schreiben: Die Raumverwaltung geht
 * direkt in die Datenbank, ohne Queue und ohne Buendeln (PLANUNG.md, Abschnitt 2.1). Das lohnt
 * sich nur bei vielen Schreibvorgaengen pro Sekunde - Raeume werden selten angelegt.
 *
 * Wie im MessageRepository: JdbcTemplate statt ORM, das SQL steht im Klartext, und jede Spalte
 * wird von Hand in ein Java-Feld uebertragen.
 */
@Repository
public class RoomRepository {

    private static final Logger log = LoggerFactory.getLogger(RoomRepository.class);

    private final JdbcTemplate jdbcTemplate;

    /**
     * Spring reicht den JdbcTemplate beim Start ueber den Konstruktor herein
     * (Konstruktor-Injektion), genau wie beim MessageRepository.
     */
    public RoomRepository(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    /**
     * Schreibt einen neuen Raum in die Tabelle room. Den Ersteller als Mitglied einzutragen ist
     * ein eigener Schritt (insertMember), den spaeter der RoomService gleich danach aufruft.
     */
    public void insertRoom(Room room) {
        String sql = "INSERT INTO room (id, name, created_by, created_at) VALUES (?, ?, ?, ?)";

        // Der Datenbank-Treiber kennt java.sql.Timestamp, darum wandeln wir den Instant vorher um.
        // Das ist der umgekehrte Weg zu toInstant() in mapRoom unten.
        Timestamp createdAt = Timestamp.from(room.createdAt());

        // update(...) ist das Gegenstueck zu query(...): Es fuehrt ein SQL aus, das etwas
        // veraendert (INSERT, UPDATE, DELETE), und setzt die Werte sicher an die Stelle der "?".
        jdbcTemplate.update(sql, room.id(), room.name(), room.createdBy(), createdAt);

        log.debug("Raum {} ({}) angelegt von {}", room.id(), room.name(), room.createdBy());
    }

    /**
     * Traegt eine Person als Mitglied eines Raums ein. Damit darf sie sofort senden und lesen -
     * es gibt keine Einladung, die erst angenommen werden muss.
     */
    public void insertMember(RoomMember member) {
        String sql = "INSERT INTO room_member (room_id, username, invited_by, joined_at) VALUES (?, ?, ?, ?)";
        Timestamp joinedAt = Timestamp.from(member.joinedAt());

        // Steht dieselbe Person schon im Raum, lehnt die Datenbank die Zeile ab: Der
        // Primaerschluessel besteht aus room_id UND username. Gibt es den Raum nicht, scheitert
        // die Zeile am Fremdschluessel auf room.id. In beiden Faellen wirft update(...) eine
        // Exception, und es wird nichts geschrieben.
        jdbcTemplate.update(sql, member.roomId(), member.username(), member.invitedBy(), joinedAt);

        log.debug("{} ist jetzt Mitglied von Raum {} (eingeladen von {})",
                member.username(), member.roomId(), member.invitedBy());
    }

    /**
     * Liefert alle Raeume, in denen der Benutzer Mitglied ist, aeltester zuerst. Es gibt diese
     * Methode fuer GET /api/rooms: jede Person soll nur ihre eigenen Raeume sehen.
     */
    public List<Room> findRoomsByMember(String username) {
        // JOIN verbindet jede Zeile aus room_member mit dem passenden Raum (gleiche ID). Der
        // Filter auf m.username laesst nur die Mitgliedschaften dieser Person uebrig - und damit
        // nur ihre Raeume. Die Kuerzel r und m sparen Schreibarbeit bei den Spaltennamen.
        String sql = "SELECT r.id, r.name, r.created_by, r.created_at "
                   + "FROM room r "
                   + "JOIN room_member m ON m.room_id = r.id "
                   + "WHERE m.username = ? "
                   + "ORDER BY r.created_at, r.id";

        List<Room> found = jdbcTemplate.query(sql, this::mapRoom, username);

        log.debug("{} Raeume fuer {} gefunden", found.size(), username);
        return found;
    }

    /**
     * Liefert ALLE Raeume, aeltester zuerst, ohne nach Mitgliedschaft zu filtern. Es gibt diese
     * Methode fuer GET /api/rooms/all: In der Chat-Oberflaeche soll jeder eingegebene Name jeden
     * Raum betreten koennen (docs/spec-chat-oberflaeche.md, Abschnitt 3).
     */
    public List<Room> findAllRooms() {
        // Gleiche Spalten und gleiche Sortierung wie in findRoomsByMember, nur ohne JOIN und
        // ohne WHERE: es braucht die Tabelle room_member hier gar nicht.
        String sql = "SELECT id, name, created_by, created_at "
                   + "FROM room "
                   + "ORDER BY created_at, id";

        List<Room> found = jdbcTemplate.query(sql, this::mapRoom);

        log.debug("{} Raeume insgesamt gefunden", found.size());
        return found;
    }

    /**
     * Prueft, ob der Benutzer Mitglied des Raums ist. Diese eine Abfrage braucht spaeter jeder
     * Aufruf von POST und GET /api/messages, bevor etwas passiert.
     */
    public boolean isMember(UUID roomId, String username) {
        // COUNT(*) liefert immer genau eine Zeile mit einer Zahl - auch wenn nichts passt (dann 0).
        // Weil (room_id, username) der Primaerschluessel ist, kann die Zahl nur 0 oder 1 sein.
        String sql = "SELECT COUNT(*) FROM room_member WHERE room_id = ? AND username = ?";

        // queryForObject(...) ist fuer Abfragen, die genau EINEN Wert liefern. Integer.class sagt,
        // in welchen Java-Typ die Zahl umgewandelt werden soll.
        Integer count = jdbcTemplate.queryForObject(sql, Integer.class, roomId, username);

        boolean member = count > 0;
        return member;
    }

    /**
     * Prueft, ob es den Raum gibt. Der RoomService braucht das vor dem Einladen: so kann er einen
     * unbekannten Raum sauber mit 404 beantworten, statt die Datenbank an einem Fremdschluessel
     * scheitern zu lassen.
     */
    public boolean roomExists(UUID roomId) {
        // Wie bei isMember: COUNT(*) liefert immer genau eine Zahl. Weil id der Primaerschluessel
        // ist, kann sie nur 0 oder 1 sein.
        String sql = "SELECT COUNT(*) FROM room WHERE id = ?";
        Integer count = jdbcTemplate.queryForObject(sql, Integer.class, roomId);

        boolean exists = count > 0;
        return exists;
    }

    /**
     * Loescht einen Raum mit allen seinen Nachrichten und Mitgliedschaften. Gibt die Anzahl
     * geloeschter Raeume zurueck: 1, wenn es ihn gab, 0, wenn nicht - daran erkennt der Service,
     * ob er mit 404 antworten muss.
     *
     * Wir loeschen bewusst von Hand statt mit ON DELETE CASCADE im Schema: So steht hier im Code,
     * was alles verschwindet und in welcher Reihenfolge (docs/spec-raumverwaltung.md).
     */
    // @Transactional: Spring legt alle drei DELETE in EINE Datenbank-Transaktion. Entweder klappen
    // alle drei, oder - wenn einer eine Exception wirft - macht die Datenbank auch die schon
    // erledigten rueckgaengig (Rollback). So bleibt nie ein halb geloeschter Raum zurueck.
    // Das funktioniert, weil Spring nicht unser Objekt direkt herausgibt, sondern eine Huelle
    // (Proxy) darum, die vor dem Aufruf die Transaktion oeffnet und danach abschliesst.
    @Transactional
    public int deleteRoom(UUID roomId) {
        // Die Reihenfolge ist zwingend: message.room_id und room_member.room_id zeigen per
        // Fremdschluessel auf room.id. Wuerden wir den Raum zuerst loeschen, wuerden noch Zeilen
        // auf ihn zeigen, und die Datenbank wuerde das DELETE ablehnen.
        int deletedMessages = jdbcTemplate.update("DELETE FROM message WHERE room_id = ?", roomId);
        int deletedMembers = jdbcTemplate.update("DELETE FROM room_member WHERE room_id = ?", roomId);

        // Erst jetzt zeigt nichts mehr auf den Raum, und er selbst darf weg.
        int deletedRooms = jdbcTemplate.update("DELETE FROM room WHERE id = ?", roomId);

        log.debug("Raum {} geloescht: {} Raum, {} Nachrichten, {} Mitglieder",
                roomId, deletedRooms, deletedMessages, deletedMembers);
        return deletedRooms;
    }

    /**
     * Wandelt EINE Ergebniszeile in ein Room-Objekt um. jdbcTemplate.query(...) ruft diese
     * Methode einmal pro gefundener Zeile auf.
     */
    private Room mapRoom(ResultSet row, int rowNumber) throws SQLException {
        UUID id = row.getObject("id", UUID.class);
        String name = row.getString("name");
        String createdBy = row.getString("created_by");

        // Zeitstempel kommen als java.sql.Timestamp und werden in einen Instant umgewandelt.
        Timestamp timestamp = row.getTimestamp("created_at");
        Instant createdAt = timestamp.toInstant();

        return new Room(id, name, createdBy, createdAt);
    }
}
