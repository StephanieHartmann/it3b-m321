package ch.benedict.m321.chat.room;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Enthaelt die Fachregeln der Raumverwaltung: Wer einen Raum anlegt, ist sofort Mitglied, und
 * einladen oder loeschen geht nur bei einem Raum, den es gibt. Der Controller kennt nur diesen
 * Service, nicht das Repository - dieselbe Schichtung wie bei den Nachrichten.
 */
@Service
public class RoomService {

    private static final Logger log = LoggerFactory.getLogger(RoomService.class);

    private final RoomRepository roomRepository;

    /**
     * Spring reicht das Repository ueber den Konstruktor herein (Konstruktor-Injektion).
     * Im Controller-Test ersetzt @MockitoBean den ganzen Service, deshalb braucht jener Test
     * keine Datenbank.
     */
    public RoomService(RoomRepository roomRepository) {
        this.roomRepository = roomRepository;
    }

    /**
     * Legt einen Raum an und traegt den Ersteller gleich als Mitglied ein. Es gibt diese Methode,
     * damit die Regel "Ersteller ist Mitglied" an genau einer Stelle steht (S3).
     */
    // @Transactional: Raum und Mitgliedschaft werden in EINER Transaktion geschrieben. Scheitert
    // das Eintragen des Mitglieds, wird auch der Raum zurueckgerollt - es gibt nie einen Raum
    // ohne Mitglied, den niemand mehr sehen koennte.
    @Transactional
    public Room createRoom(NewRoom incoming) {
        // ID und Zeitpunkt vergibt der Server, wie im MessageService bei den Nachrichten.
        UUID id = UUID.randomUUID();
        Instant now = Instant.now();

        Room room = new Room(id, incoming.name(), incoming.username(), now);
        roomRepository.insertRoom(room);

        // Der Ersteller hat sich gewissermassen selbst eingeladen, darum steht er auch als
        // invitedBy drin.
        RoomMember creator = new RoomMember(id, incoming.username(), incoming.username(), now);
        roomRepository.insertMember(creator);

        log.info("Raum {} ({}) angelegt, {} ist Mitglied", id, incoming.name(), incoming.username());
        return room;
    }

    /**
     * Laedt eine Person in einen Raum ein. Sie ist damit sofort Mitglied - es gibt keine
     * Einladung, die erst angenommen werden muss (PLANUNG.md, Abschnitt 3).
     */
    public RoomMember addMember(UUID roomId, NewMember incoming) {
        // Zuerst pruefen, ob es den Raum gibt. Ohne diese Pruefung wuerde das INSERT am
        // Fremdschluessel scheitern, und der Client bekaeme einen nichtssagenden Fehler 500.
        boolean exists = roomRepository.roomExists(roomId);
        if (!exists) {
            log.warn("Einladung in unbekannten Raum {} abgelehnt", roomId);
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Raum " + roomId + " gibt es nicht");
        }

        Instant now = Instant.now();
        RoomMember member = new RoomMember(roomId, incoming.username(), incoming.invitedBy(), now);
        roomRepository.insertMember(member);

        log.info("{} von {} in Raum {} eingeladen", incoming.username(), incoming.invitedBy(), roomId);
        return member;
    }

    /**
     * Liefert die Raeume, in denen der Benutzer Mitglied ist. Bewusst duenn: eine eigene
     * Service-Methode, damit der Controller das Repository nicht kennen muss.
     */
    public List<Room> listRooms(String username) {
        log.debug("Raumliste angefordert fuer {}", username);
        return roomRepository.findRoomsByMember(username);
    }

    /**
     * Liefert alle Raeume, unabhaengig von Mitgliedschaften. Bewusst duenn wie listRooms: der
     * Controller soll das Repository nicht kennen.
     */
    public List<Room> listAllRooms() {
        log.debug("Liste aller Raeume angefordert");
        return roomRepository.findAllRooms();
    }

    /**
     * Loescht einen Raum samt Nachrichten und Mitgliedschaften. Die Reihenfolge und die
     * Transaktion regelt das Repository; hier wird nur entschieden, ob es 404 gibt.
     */
    public void deleteRoom(UUID roomId) {
        int deletedRooms = roomRepository.deleteRoom(roomId);

        // 0 geloeschte Raeume heisst: Diesen Raum gab es gar nicht.
        if (deletedRooms == 0) {
            log.warn("Loeschen von unbekanntem Raum {} abgelehnt", roomId);
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Raum " + roomId + " gibt es nicht");
        }

        log.info("Raum {} geloescht", roomId);
    }
}
