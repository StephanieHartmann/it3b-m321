// Verhalten der Chat-Oberflaeche: Raeume laden, einen Raum waehlen, seinen Verlauf anzeigen
// und Nachrichten senden. Der Live-Stream kommt in Schritt 4 dazu.
//
// Alle Aufrufe gehen an relative Pfade (/api/...). Der Browser schickt sie damit an dieselbe
// Adresse, von der die Seite kam: an das Gateway. Darum gibt es kein CORS.

// Platzhalter fuer den Benutzernamen. Er steht hier, bis es das Login mit Keycloak gibt
// (Phase 7). Danach kommt der Name aus dem Token und diese Konstante faellt weg.
const BENUTZERNAME = "lernende1";

// Die Id des Raums, der gerade angezeigt wird. null, solange noch keiner gewaehlt ist.
let aktuelleRaumId = null;

// Die Elemente der Seite, mit denen das Skript arbeitet. Wir suchen sie einmal heraus,
// statt bei jedem Gebrauch neu. Die Ids stehen in index.html.
const benutzerAnzeige = document.getElementById("benutzer-name");
const raumListe = document.getElementById("raum-liste");
const raumTitel = document.getElementById("raum-titel");
const nachrichtenListe = document.getElementById("nachrichten-liste");
const sendeFormular = document.getElementById("sende-formular");
const eingabeFeld = document.getElementById("eingabe-feld");
const fehlerZeile = document.getElementById("fehler-zeile");

// Einstieg: richtet die Seite ein, sobald app.js laeuft. Es gibt sie, damit klar an einer
// Stelle steht, was beim Oeffnen der Seite passiert.
function starteSeite() {
    benutzerAnzeige.textContent = BENUTZERNAME;
    // Das Formular meldet "submit" bei Klick auf "Senden" und bei Enter im Eingabefeld.
    sendeFormular.addEventListener("submit", sendeNachricht);
    ladeRaeume();
}

// Holt JSON von einer Adresse des chat-service. Gibt die gelesenen Daten zurueck, oder null,
// wenn etwas schiefging - dann steht die Meldung schon in der Fehlerzeile. Es gibt sie, damit
// Raeume und Verlauf dieselbe Fehlerbehandlung haben, statt sie zweimal zu schreiben.
async function holeJson(adresse, wasGeladenWird) {
    let antwort;
    try {
        // fetch schickt die Anfrage los. "await" wartet auf die Antwort, ohne die Seite
        // einzufrieren: der Browser bleibt bedienbar, bis die Antwort da ist.
        antwort = await fetch(adresse);
    } catch (fehler) {
        // fetch wirft nur, wenn gar keine Antwort kommt (Server weg, Netz weg).
        zeigeFehler(wasGeladenWird + " konnte nicht geladen werden: keine Verbindung zum Server.");
        return null;
    }
    // Ein Status wie 404 oder 500 ist fuer fetch KEIN Fehler, er wirft dabei nicht.
    // Darum pruefen wir selbst: "ok" ist true bei den Statuscodes 200 bis 299.
    if (!antwort.ok) {
        zeigeFehler(wasGeladenWird + " konnte nicht geladen werden (Status " + antwort.status + ").");
        return null;
    }
    const daten = await antwort.json();
    return daten;
}

// Laedt die Raeume des Benutzers und zeigt sie als Liste an. Laeuft einmal beim Start.
async function ladeRaeume() {
    // encodeURIComponent macht den Namen sicher fuer die Adresse: Zeichen wie & oder ?
    // wuerden die Adresse sonst zerlegen.
    const adresse = "/api/rooms?username=" + encodeURIComponent(BENUTZERNAME);
    const raeume = await holeJson(adresse, "Die Raumliste");
    if (raeume === null) {
        return;
    }
    if (raeume.length === 0) {
        zeigeHinweis(raumListe, "Noch keine Räume.");
        return;
    }
    for (const raum of raeume) {
        zeigeRaum(raum);
    }
}

// Fuegt EINEN Raum als anklickbaren Knopf in die Raumliste ein.
function zeigeRaum(raum) {
    const eintrag = document.createElement("li");
    const knopf = document.createElement("button");
    // Der Raumname kommt vom Server und damit letztlich von einer Person - darum als Text,
    // nicht als HTML (siehe zeigeNachricht).
    knopf.textContent = raum.name;
    // Die Funktion merkt sich "raum" und "knopf" dieses einen Eintrags. Beim Klick weiss
    // sie darum, welcher Raum gemeint ist.
    knopf.addEventListener("click", function () {
        waehleRaum(raum, knopf);
    });
    eintrag.appendChild(knopf);
    raumListe.appendChild(eintrag);
}

// Wechselt die Anzeige auf einen anderen Raum und laedt dessen Verlauf.
async function waehleRaum(raum, knopf) {
    aktuelleRaumId = raum.id;
    markiereAktivenRaum(knopf);
    raumTitel.textContent = raum.name;
    zeigeFehler("");
    // Die Nachrichten des vorherigen Raums entfernen.
    nachrichtenListe.replaceChildren();
    await ladeVerlauf(raum.id);
}

// Hebt den gewaehlten Raum hervor und nimmt die Hervorhebung vom vorherigen weg.
function markiereAktivenRaum(gewaehlterKnopf) {
    const alleKnoepfe = raumListe.querySelectorAll("button");
    for (const knopf of alleKnoepfe) {
        knopf.classList.remove("aktiv");
    }
    gewaehlterKnopf.classList.add("aktiv");
}

// Laedt die letzten Nachrichten eines Raums und zeigt sie an, aelteste oben.
async function ladeVerlauf(raumId) {
    const adresse = "/api/messages?roomId=" + encodeURIComponent(raumId);
    const nachrichten = await holeJson(adresse, "Der Verlauf");
    if (nachrichten === null) {
        return;
    }
    // Waehrend wir auf die Antwort gewartet haben, kann die Person schon einen anderen Raum
    // angeklickt haben. Dann gehoert dieser Verlauf nicht mehr auf die Seite - sonst stuenden
    // die Nachrichten von Raum A unter dem Titel von Raum B.
    if (raumId !== aktuelleRaumId) {
        return;
    }
    if (nachrichten.length === 0) {
        zeigeHinweis(nachrichtenListe, "Noch keine Nachrichten in diesem Raum.");
        return;
    }
    // Der Server liefert die neueste Nachricht zuerst. Angezeigt wird die aelteste oben,
    // darum gehen wir die Liste von hinten nach vorne durch.
    for (let position = nachrichten.length - 1; position >= 0; position--) {
        zeigeNachricht(nachrichten[position]);
    }
}

// Fuegt EINE Nachricht unten an die Nachrichtenliste an. Verlauf und (ab Schritt 4) der
// Live-Stream benutzen beide diese Funktion, damit jede Nachricht auf dieselbe Weise
// - und damit sicher - auf die Seite kommt.
function zeigeNachricht(nachricht) {
    // Steht noch der Hinweis "Noch keine Nachrichten" da, muss er der ersten Nachricht weichen.
    entferneHinweis(nachrichtenListe);

    const eintrag = document.createElement("li");
    const absender = document.createElement("span");
    absender.className = "absender";
    const text = document.createElement("span");

    // textContent setzt die Zeichen als reinen Text ein, NIE innerHTML. innerHTML wuerde den
    // Text als HTML lesen: eine Nachricht wie <img src=x onerror=alert(1)> liefe dann als
    // Programm im Browser jeder Person, die den Raum offen hat (Cross-Site-Scripting, XSS).
    // Mit textContent erscheinen genau diese Zeichen einfach als Text.
    absender.textContent = nachricht.sender;
    text.textContent = nachricht.text;

    eintrag.appendChild(absender);
    eintrag.appendChild(text);
    nachrichtenListe.appendChild(eintrag);

    // Ganz nach unten rollen, damit die neueste Nachricht sichtbar ist.
    nachrichtenListe.scrollTop = nachrichtenListe.scrollHeight;
}

// Schickt den Text aus dem Eingabefeld als Nachricht in den gewaehlten Raum. Wird vom
// Formular bei Klick auf "Senden" und bei Enter aufgerufen.
async function sendeNachricht(ereignis) {
    // Ohne diese Zeile wuerde der Browser das Formular auf die klassische Art abschicken
    // und dabei die ganze Seite neu laden.
    ereignis.preventDefault();

    const text = eingabeFeld.value;
    if (aktuelleRaumId === null) {
        zeigeFehler("Bitte zuerst links einen Raum wählen.");
        return;
    }
    // Nur Leerzeichen lehnt der Server ohnehin ab (400). Wir schicken so etwas gar nicht erst.
    if (text.trim() === "") {
        return;
    }

    const neueNachricht = {
        roomId: aktuelleRaumId,
        sender: BENUTZERNAME,
        text: text
    };
    const erfolgreich = await schickeAnServer(neueNachricht);

    // Das Feld wird ERST geleert, wenn der Server die Nachricht angenommen hat. Ging etwas
    // schief, bleibt der Text stehen und kann einfach noch einmal gesendet werden.
    if (erfolgreich) {
        eingabeFeld.value = "";
        zeigeFehler("");
    }
}

// Schickt eine neue Nachricht per POST an den chat-service. Gibt true zurueck, wenn der
// Server sie angenommen hat (Status 2xx), sonst false - die Meldung steht dann schon in der
// Fehlerzeile.
async function schickeAnServer(neueNachricht) {
    // Der Koerper der Anfrage ist JSON. Der Header sagt dem chat-service, dass es JSON ist,
    // sonst liest Spring den Koerper nicht als NewMessage.
    const einstellungen = {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(neueNachricht)
    };
    let antwort;
    try {
        antwort = await fetch("/api/messages", einstellungen);
    } catch (fehler) {
        zeigeFehler("Senden fehlgeschlagen: keine Verbindung zum Server.");
        return false;
    }
    if (!antwort.ok) {
        zeigeFehler("Senden fehlgeschlagen (Status " + antwort.status + ").");
        return false;
    }
    return true;
}

// Zeigt eine Meldung in der Fehlerzeile. Ein leerer Text leert die Zeile (CSS blendet sie
// dann aus).
function zeigeFehler(meldung) {
    fehlerZeile.textContent = meldung;
}

// Zeigt einen grauen Hinweis als einzigen Eintrag in einer Liste, z. B. "Noch keine Räume".
function zeigeHinweis(liste, hinweisText) {
    const eintrag = document.createElement("li");
    eintrag.className = "hinweis";
    eintrag.textContent = hinweisText;
    liste.appendChild(eintrag);
}

// Entfernt einen Hinweis aus einer Liste, falls einer da ist.
function entferneHinweis(liste) {
    const hinweis = liste.querySelector(".hinweis");
    if (hinweis !== null) {
        hinweis.remove();
    }
}

starteSeite();
