package ch.benedict.m321.chat.room;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.server.ResponseStatusException;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Testet den RoomController allein, ohne Datenbank: geprueft werden nur die HTTP-Seite, also
 * Statuscodes und JSON. Den RoomService ersetzt eine Attrappe (@MockitoBean), genau wie im
 * MessageControllerTest. Ob das SQL stimmt, prueft schon der RoomRepositoryTest.
 */
@WebMvcTest(RoomController.class)
class RoomControllerTest {

    private static final UUID ROOM_ID = UUID.fromString("22222222-2222-2222-2222-222222222222");
    private static final Instant CREATED_AT = Instant.parse("2026-12-16T09:00:00Z");

    @Autowired
    private MockMvc mockMvc;

    @MockitoBean
    private RoomService roomService;

    /**
     * Ein neuer Raum wird mit 201 Created beantwortet, und im JSON steht der Raum mit der ID,
     * die der Service vergeben hat.
     */
    @Test
    void createRoomReturns201WithRoom() throws Exception {
        Room created = new Room(ROOM_ID, "Projekt", "anna", CREATED_AT);
        when(roomService.createRoom(any())).thenReturn(created);

        String body = """
                {
                  "name": "Projekt",
                  "username": "anna"
                }
                """;

        mockMvc.perform(post("/api/rooms")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").value(ROOM_ID.toString()))
                .andExpect(jsonPath("$.createdBy").value("anna"));
    }

    /**
     * Ein Raum ohne Namen wird mit 400 abgelehnt, noch bevor der Service etwas tut.
     */
    @Test
    void createRoomRejectsBlankName() throws Exception {
        String body = """
                {
                  "name": "   ",
                  "username": "anna"
                }
                """;

        mockMvc.perform(post("/api/rooms")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isBadRequest());
    }

    /**
     * Eine Einladung wird mit 201 Created beantwortet, im JSON steht die neue Mitgliedschaft.
     */
    @Test
    void addMemberReturns201WithMembership() throws Exception {
        RoomMember added = new RoomMember(ROOM_ID, "ben", "anna", CREATED_AT);
        when(roomService.addMember(eq(ROOM_ID), any())).thenReturn(added);

        String body = """
                {
                  "username": "ben",
                  "invitedBy": "anna"
                }
                """;

        mockMvc.perform(post("/api/rooms/" + ROOM_ID + "/members")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.username").value("ben"))
                .andExpect(jsonPath("$.invitedBy").value("anna"));
    }

    /**
     * Die Raumliste kommt mit 200 OK als JSON-Array.
     */
    @Test
    void listRoomsReturns200() throws Exception {
        Room room = new Room(ROOM_ID, "Projekt", "anna", CREATED_AT);
        when(roomService.listRooms("anna")).thenReturn(List.of(room));

        mockMvc.perform(get("/api/rooms").param("username", "anna"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].name").value("Projekt"));
    }

    /**
     * GET /api/rooms/all braucht keinen username und liefert alle Raeume, die der Service
     * zurueckgibt - in derselben Reihenfolge.
     */
    @Test
    void listAllRoomsReturns200WithoutUsername() throws Exception {
        Room first = new Room(ROOM_ID, "Allgemein", "lehrperson", CREATED_AT);
        Room second = new Room(UUID.randomUUID(), "Projekt", "anna", CREATED_AT);
        when(roomService.listAllRooms()).thenReturn(List.of(first, second));

        mockMvc.perform(get("/api/rooms/all"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].name").value("Allgemein"))
                .andExpect(jsonPath("$[1].name").value("Projekt"));
    }

    /**
     * Ein geloeschter Raum wird mit 204 No Content beantwortet: es gibt nichts mehr zu zeigen.
     * Die Attrappe tut bei deleteRoom von sich aus nichts, also "klappt" das Loeschen.
     */
    @Test
    void deleteRoomReturns204() throws Exception {
        mockMvc.perform(delete("/api/rooms/" + ROOM_ID))
                .andExpect(status().isNoContent());
    }

    /**
     * Meldet der Service, dass es den Raum nicht gibt, kommt 404 beim Client an.
     */
    @Test
    void deleteUnknownRoomReturns404() throws Exception {
        // deleteRoom liefert nichts zurueck (void), darum geht "when(...).thenReturn(...)" hier
        // nicht. doThrow(...).when(...) sagt der Attrappe: wirf diese Exception, sobald
        // deleteRoom mit genau dieser ID aufgerufen wird.
        ResponseStatusException notFound = new ResponseStatusException(HttpStatus.NOT_FOUND, "Raum unbekannt");
        doThrow(notFound).when(roomService).deleteRoom(ROOM_ID);

        mockMvc.perform(delete("/api/rooms/" + ROOM_ID))
                .andExpect(status().isNotFound());
    }
}
