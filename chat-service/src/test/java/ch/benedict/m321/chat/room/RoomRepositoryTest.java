package ch.benedict.m321.chat.room;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import ch.benedict.m321.chat.TestcontainersConfiguration;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Prueft das RoomRepository gegen eine echte PostgreSQL-Datenbank in Docker, mit demselben Schema
 * wie im Betrieb. Ein Mock wuerde hier nichts beweisen: Ob das SQL stimmt und ob die
 * Fremdschluessel das Loeschen erlauben, weiss nur die echte Datenbank.
 *
 * Alle Tests teilen sich dieselbe Datenbank. Damit sie sich nicht gegenseitig stoeren, benutzt
 * jeder Test eigene, zufaellige Raum-IDs und eigene Benutzernamen.
 */
@SpringBootTest
@Import(TestcontainersConfiguration.class)
class RoomRepositoryTest {

    // Fester Zeitpunkt statt Instant.now(): PostgreSQL speichert nur Mikrosekunden. Ein Zeitpunkt
    // mit Nanosekunden kaeme leicht veraendert zurueck, und der Vergleich mit equals scheiterte.
    private static final Instant CREATED_AT = Instant.parse("2026-12-15T10:00:00Z");

    @Autowired
    private RoomRepository roomRepository;

    // Fuer die Kontrolle "ist wirklich alles weg?" zaehlen wir direkt in den Tabellen, an der
    // Klasse vorbei, die wir gerade pruefen.
    @Autowired
    private JdbcTemplate jdbcTemplate;

    /**
     * Ein angelegter Raum, in dem der Ersteller Mitglied ist, taucht in seiner Raumliste auf,
     * mit genau den Werten, die wir gespeichert haben.
     */
    @Test
    void insertedRoomIsFoundByItsMember() {
        Room room = newRoom("Projekt", "anna-1");
        roomRepository.insertRoom(room);
        roomRepository.insertMember(newMember(room.id(), "anna-1", "anna-1"));

        List<Room> roomsOfAnna = roomRepository.findRoomsByMember("anna-1");

        assertEquals(1, roomsOfAnna.size());
        assertEquals(room, roomsOfAnna.get(0));
    }

    /**
     * isMember sagt true fuer eine eingetragene Person und false fuer eine, die nie eingeladen
     * wurde, im selben Raum.
     */
    @Test
    void isMemberIsTrueOnlyForInsertedMembers() {
        Room room = newRoom("Projekt", "anna-2");
        roomRepository.insertRoom(room);
        roomRepository.insertMember(newMember(room.id(), "ben-2", "anna-2"));

        boolean benIsMember = roomRepository.isMember(room.id(), "ben-2");
        boolean carlaIsMember = roomRepository.isMember(room.id(), "carla-2");

        assertTrue(benIsMember);
        assertFalse(carlaIsMember);
    }

    /**
     * roomExists sagt true fuer einen angelegten Raum und false fuer eine ID, die es nie gab.
     */
    @Test
    void roomExistsIsTrueOnlyForInsertedRooms() {
        Room room = newRoom("Projekt", "anna-5");
        roomRepository.insertRoom(room);
        UUID unknownRoomId = UUID.randomUUID();

        boolean insertedExists = roomRepository.roomExists(room.id());
        boolean unknownExists = roomRepository.roomExists(unknownRoomId);

        assertTrue(insertedExists);
        assertFalse(unknownExists);
    }

    /**
     * Die Raumliste eines Benutzers enthaelt nur Raeume, in denen er Mitglied ist, nicht alle
     * Raeume der Datenbank.
     */
    @Test
    void findRoomsByMemberReturnsOnlyOwnRooms() {
        Room roomWithBen = newRoom("Mit Ben", "anna-3");
        Room roomWithoutBen = newRoom("Ohne Ben", "anna-3");
        roomRepository.insertRoom(roomWithBen);
        roomRepository.insertRoom(roomWithoutBen);
        roomRepository.insertMember(newMember(roomWithBen.id(), "anna-3", "anna-3"));
        roomRepository.insertMember(newMember(roomWithBen.id(), "ben-3", "anna-3"));
        roomRepository.insertMember(newMember(roomWithoutBen.id(), "anna-3", "anna-3"));

        List<Room> roomsOfBen = roomRepository.findRoomsByMember("ben-3");
        List<Room> roomsOfAnna = roomRepository.findRoomsByMember("anna-3");

        assertEquals(1, roomsOfBen.size());
        assertEquals(roomWithBen.id(), roomsOfBen.get(0).id());
        assertEquals(2, roomsOfAnna.size());
    }

    /**
     * findAllRooms liefert auch einen Raum, in dem niemand Mitglied ist - genau den Fall, den
     * findRoomsByMember nie findet. Die Datenbank teilen sich alle Tests, darum pruefen wir nur,
     * ob UNSER Raum dabei ist, nicht die genaue Anzahl.
     */
    @Test
    void findAllRoomsAlsoReturnsRoomsWithoutMembers() {
        Room roomWithoutMembers = newRoom("Ohne Mitglieder", "anna-7");
        roomRepository.insertRoom(roomWithoutMembers);

        List<Room> allRooms = roomRepository.findAllRooms();

        boolean found = false;
        for (Room room : allRooms) {
            if (room.id().equals(roomWithoutMembers.id())) {
                found = true;
            }
        }
        assertTrue(found);
    }

    /**
     * deleteRoom entfernt Nachrichten, Mitglieder und den Raum selbst, ohne an einem
     * Fremdschluessel zu scheitern, und laesst einen anderen Raum unberuehrt.
     */
    @Test
    void deleteRoomRemovesMessagesMembersAndRoom() {
        Room room = newRoom("Wird geloescht", "anna-4");
        Room otherRoom = newRoom("Bleibt", "anna-4");
        roomRepository.insertRoom(room);
        roomRepository.insertRoom(otherRoom);
        roomRepository.insertMember(newMember(room.id(), "anna-4", "anna-4"));
        roomRepository.insertMember(newMember(otherRoom.id(), "anna-4", "anna-4"));
        insertMessage(room.id());
        insertMessage(otherRoom.id());

        int deletedRooms = roomRepository.deleteRoom(room.id());

        assertEquals(1, deletedRooms);
        assertEquals(0, countRows("message", room.id()));
        assertEquals(0, countRows("room_member", room.id()));
        assertEquals(0, countRoom(room.id()));

        // Die WHERE-Bedingungen treffen nur den geloeschten Raum.
        assertEquals(1, countRows("message", otherRoom.id()));
        assertEquals(1, countRows("room_member", otherRoom.id()));
        assertEquals(1, countRoom(otherRoom.id()));
    }

    /**
     * Fuer einen Raum, den es nicht gibt, meldet deleteRoom 0. Daran erkennt spaeter der
     * Service, dass er mit 404 antworten muss.
     */
    @Test
    void deleteUnknownRoomReturnsZero() {
        UUID unknownRoomId = UUID.randomUUID();

        int deletedRooms = roomRepository.deleteRoom(unknownRoomId);

        assertEquals(0, deletedRooms);
    }

    /**
     * Baut einen Raum mit zufaelliger ID, damit sich die Tests nicht in die Quere kommen.
     */
    private Room newRoom(String name, String createdBy) {
        UUID id = UUID.randomUUID();
        return new Room(id, name, createdBy, CREATED_AT);
    }

    /**
     * Baut eine Mitgliedschaft mit dem festen Testzeitpunkt.
     */
    private RoomMember newMember(UUID roomId, String username, String invitedBy) {
        return new RoomMember(roomId, username, invitedBy, CREATED_AT);
    }

    /**
     * Schreibt eine Nachricht direkt in die Tabelle. Im Betrieb macht das der batch-writer, der
     * in diesem Test nicht mitlaeuft.
     */
    private void insertMessage(UUID roomId) {
        String sql = "INSERT INTO message (id, room_id, sender, text, sent_at) VALUES (?, ?, ?, ?, ?)";
        Timestamp sentAt = Timestamp.from(CREATED_AT);
        jdbcTemplate.update(sql, UUID.randomUUID(), roomId, "anna", "Hallo", sentAt);
    }

    /**
     * Zaehlt die Zeilen einer Tabelle (message oder room_member), die zu einem Raum gehoeren.
     * Der Tabellenname kommt nur aus diesem Test, nie von aussen, darum darf er in den Text.
     */
    private int countRows(String table, UUID roomId) {
        String sql = "SELECT COUNT(*) FROM " + table + " WHERE room_id = ?";
        Integer count = jdbcTemplate.queryForObject(sql, Integer.class, roomId);
        return count;
    }

    /**
     * Zaehlt, ob es den Raum selbst noch gibt (0 oder 1).
     */
    private int countRoom(UUID roomId) {
        String sql = "SELECT COUNT(*) FROM room WHERE id = ?";
        Integer count = jdbcTemplate.queryForObject(sql, Integer.class, roomId);
        return count;
    }
}
