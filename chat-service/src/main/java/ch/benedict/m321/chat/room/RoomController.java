package ch.benedict.m321.chat.room;

import java.util.List;
import java.util.UUID;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * Die REST-Schnittstelle der Raumverwaltung: Raeume anlegen, einladen, auflisten und loeschen.
 * Wie der MessageController enthaelt sie nur HTTP-Kram (Eingaben pruefen, Statuscodes); die
 * Regeln stehen im RoomService.
 *
 * Alle Benutzernamen sind Platzhalter, bis Keycloak angebunden ist (Phase 7). Das steht in der
 * Swagger-Doku jedes Endpunkts, damit niemand sie fuer eine echte Anmeldung haelt.
 */
@RestController
@RequestMapping("/api/rooms")
@Tag(name = "Raeume", description = "Raeume anlegen, Personen einladen, eigene Raeume auflisten, Raeume loeschen")
public class RoomController {

    private static final Logger log = LoggerFactory.getLogger(RoomController.class);

    private final RoomService roomService;

    /**
     * Spring reicht den RoomService ueber den Konstruktor herein (Konstruktor-Injektion).
     */
    public RoomController(RoomService roomService) {
        this.roomService = roomService;
    }

    /**
     * Legt einen Raum an. Der Ersteller ist danach sofort Mitglied. Die Antwort ist 201 Created,
     * weil der Raum - anders als eine Nachricht - in diesem Moment wirklich gespeichert ist.
     */
    @Operation(
            summary = "Raum anlegen",
            description = "Legt einen Raum an und traegt den Ersteller im selben Schritt als "
                        + "Mitglied ein. 'username' ist ein PLATZHALTER bis Keycloak da ist.")
    @ApiResponse(responseCode = "201", description = "Raum angelegt, Ersteller ist Mitglied")
    @ApiResponse(responseCode = "400", description = "name oder username fehlt oder ist leer")
    @PostMapping
    public ResponseEntity<Room> createRoom(@RequestBody NewRoom incoming) {
        log.info("Raum anlegen angefragt: {} von {}", incoming.name(), incoming.username());

        // Eingaben pruefen, bevor etwas in die Datenbank geht. Die Spalten sind NOT NULL - ohne
        // diese Pruefung kaeme bei einem fehlenden Feld ein Datenbankfehler als 500 zurueck.
        if (incoming.name() == null || incoming.name().isBlank()) {
            log.warn("Raum ohne Namen abgelehnt");
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "name darf nicht leer sein");
        }
        if (incoming.username() == null || incoming.username().isBlank()) {
            log.warn("Raum ohne Ersteller abgelehnt");
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "username fehlt");
        }

        Room created = roomService.createRoom(incoming);

        // status(HttpStatus.CREATED) setzt 201, body(...) legt den Raum mit der vom Server
        // vergebenen id und createdAt als JSON in die Antwort.
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }

    /**
     * Laedt eine Person per Benutzername in einen Raum ein. Sie ist sofort Mitglied, ohne
     * Bestaetigung.
     */
    @Operation(
            summary = "Person einladen",
            description = "Traegt die Person sofort als Mitglied ein, es gibt keine Einladung zum "
                        + "Annehmen. BEKANNTE EINSCHRAENKUNG (offener Punkt 5): Der eingeladene "
                        + "Name wird NICHT gegen Keycloak geprueft - ein Tippfehler legt eine "
                        + "Mitgliedschaft fuer jemanden an, den es nicht gibt. 'invitedBy' ist "
                        + "ein PLATZHALTER bis Keycloak da ist.")
    @ApiResponse(responseCode = "201", description = "Person ist jetzt Mitglied")
    @ApiResponse(responseCode = "400", description = "username oder invitedBy fehlt oder ist leer")
    @ApiResponse(responseCode = "404", description = "Diesen Raum gibt es nicht")
    @PostMapping("/{id}/members")
    public ResponseEntity<RoomMember> addMember(

            // @PathVariable liest den Wert aus dem Pfad selbst, hier den Teil {id} in
            // /api/rooms/{id}/members - anders als @RequestParam, das hinter dem ? steht.
            @Parameter(description = "ID des Raums", required = true,
                       example = "11111111-1111-1111-1111-111111111111")
            @PathVariable UUID id,

            @RequestBody NewMember incoming) {

        log.info("Einladung angefragt: {} in Raum {} durch {}", incoming.username(), id, incoming.invitedBy());

        if (incoming.username() == null || incoming.username().isBlank()) {
            log.warn("Einladung ohne username fuer Raum {} abgelehnt", id);
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "username fehlt");
        }
        if (incoming.invitedBy() == null || incoming.invitedBy().isBlank()) {
            log.warn("Einladung ohne invitedBy fuer Raum {} abgelehnt", id);
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invitedBy fehlt");
        }

        RoomMember added = roomService.addMember(id, incoming);
        return ResponseEntity.status(HttpStatus.CREATED).body(added);
    }

    /**
     * Listet die Raeume, in denen der Benutzer Mitglied ist - und nur diese.
     */
    @Operation(
            summary = "Eigene Raeume auflisten",
            description = "Gibt nur die Raeume zurueck, in denen 'username' Mitglied ist. "
                        + "'username' ist ein PLATZHALTER bis Keycloak da ist.")
    @ApiResponse(responseCode = "200", description = "Raumliste, moeglicherweise leer")
    @ApiResponse(responseCode = "400", description = "username fehlt oder ist leer")
    @GetMapping
    public List<Room> listRooms(
            @Parameter(description = "PLATZHALTER bis Keycloak da ist: wessen Raeume", required = true,
                       example = "lernende1")
            @RequestParam String username) {

        if (username.isBlank()) {
            log.warn("Raumliste ohne username abgelehnt");
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "username darf nicht leer sein");
        }

        List<Room> rooms = roomService.listRooms(username);

        log.info("Raumliste fuer {}: {} Raeume", username, rooms.size());
        return rooms;
    }

    /**
     * Listet alle Raeume, ohne nach Mitgliedschaft zu filtern. Es gibt diesen Endpunkt fuer die
     * Chat-Oberflaeche: dort kann sich jede Person einen beliebigen Namen geben, und dieser
     * Name ist anfangs nirgends Mitglied - mit GET /api/rooms?username=... saehe sie nichts.
     */
    @Operation(
            summary = "Alle Raeume auflisten",
            description = "Gibt alle Raeume zurueck, unabhaengig von Mitgliedschaften. Fuer die "
                        + "Chat-Oberflaeche, in der jeder eingegebene Name jeden Raum betreten darf. "
                        + "GET /api/rooms?username=... bleibt unveraendert.")
    @ApiResponse(responseCode = "200", description = "Alle Raeume, aeltester zuerst, moeglicherweise leer")
    // "/all" ist ein fester Pfad. Er kommt nicht mit DELETE /api/rooms/{id} in Konflikt: dort ist
    // die Methode DELETE, hier GET - und ein GET /api/rooms/{id} gibt es nicht.
    @GetMapping("/all")
    public List<Room> listAllRooms() {
        List<Room> rooms = roomService.listAllRooms();

        log.info("Liste aller Raeume: {} Raeume", rooms.size());
        return rooms;
    }

    /**
     * Loescht einen Raum samt Nachrichten und Mitgliedschaften. Die Antwort ist 204 No Content:
     * es hat geklappt, und es gibt nichts mehr, was man zurueckgeben koennte.
     */
    @Operation(
            summary = "Raum loeschen",
            description = "Loescht den Raum mit allen Nachrichten und Mitgliedschaften in einer "
                        + "Transaktion (erst Nachrichten, dann Mitglieder, dann den Raum).")
    @ApiResponse(responseCode = "204", description = "Raum geloescht")
    @ApiResponse(responseCode = "404", description = "Diesen Raum gibt es nicht")
    @DeleteMapping("/{id}")
    public ResponseEntity<Void> deleteRoom(
            @Parameter(description = "ID des Raums", required = true,
                       example = "11111111-1111-1111-1111-111111111111")
            @PathVariable UUID id) {

        log.info("Loeschen angefragt: Raum {}", id);

        // Gibt es den Raum nicht, wirft der Service eine ResponseStatusException mit 404, und
        // Spring baut daraus die Antwort - die naechste Zeile wird dann nicht mehr erreicht.
        roomService.deleteRoom(id);

        // noContent() setzt 204, build() schickt die Antwort ohne Koerper ab.
        return ResponseEntity.noContent().build();
    }
}
