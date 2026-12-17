// Verhalten der Chat-Oberflaeche: Raeume laden, einen Raum waehlen, seinen Verlauf anzeigen,
// neue Nachrichten live empfangen (Server-Sent Events) und Nachrichten senden.
//
// Alle Aufrufe gehen an relative Pfade (/api/...). Der Browser schickt sie damit an dieselbe
// Adresse, von der die Seite kam: an das Gateway. Darum gibt es kein CORS.

// Der Name, den die Person auf dem ersten Bildschirm eingegeben hat. null, solange noch
// keiner eingegeben ist. Er lebt nur in diesem Fenster: zwei Fenster koennen darum zwei
// verschiedene Namen haben, und nach dem Neuladen wird wieder gefragt. Es gibt kein
// Passwort - bis zum Login mit Keycloak kann sich jede Person jeden Namen geben.
let benutzerName = null;

// Laenger darf der Name nicht sein: die Spalte "sender" in der Datenbank ist VARCHAR(100).
const LAENGSTER_NAME = 100;

// Die Id des Raums, der gerade angezeigt wird. null, solange noch keiner gewaehlt ist.
let aktuelleRaumId = null;

// Die offene Live-Verbindung (EventSource) zum gewaehlten Raum, oder null, wenn keine offen
// ist. Wir merken sie uns, damit wir sie beim Raumwechsel wieder schliessen koennen.
let aktuelleVerbindung = null;

// So lange wartet die Seite nach einem endgueltigen Verbindungsabbruch, bevor sie selbst neu
// verbindet: 3000 Millisekunden = 3 Sekunden. Genug, damit ein neu startender chat-service
// nicht im Sekundentakt angefragt wird, und kurz genug, dass man nicht lange wartet.
const WARTEZEIT_NEUVERBINDUNG_MS = 3000;

// Die Ids aller Nachrichten, die im aktuellen Raum schon angezeigt werden. Ein Set enthaelt
// jeden Wert hoechstens einmal und beantwortet "ist diese Id schon drin?" schnell. Damit
// erkennen wir Nachrichten, die doppelt ankommen: aus dem Verlauf UND aus dem Stream, oder
// beim Nachholen nach einer Neuverbindung.
const angezeigteIds = new Set();

// Die Elemente der Seite, mit denen das Skript arbeitet. Wir suchen sie einmal heraus,
// statt bei jedem Gebrauch neu. Die Ids stehen in index.html.
const namensBildschirm = document.getElementById("namens-bildschirm");
const namensFormular = document.getElementById("namens-formular");
const namensFeld = document.getElementById("namens-feld");
const namensFehler = document.getElementById("namens-fehler");
const chatBildschirm = document.getElementById("chat-bildschirm");
const angemeldetAnzeige = document.getElementById("angemeldet-anzeige");
const benutzerAnzeige = document.getElementById("benutzer-name");
const raumListe = document.getElementById("raum-liste");
const raumTitel = document.getElementById("raum-titel");
const nachrichtenListe = document.getElementById("nachrichten-liste");
const sendeFormular = document.getElementById("sende-formular");
const eingabeFeld = document.getElementById("eingabe-feld");
const fehlerZeile = document.getElementById("fehler-zeile");
const verbindungsStatus = document.getElementById("verbindungs-status");

// Einstieg: richtet die Seite ein, sobald app.js laeuft. Es gibt sie, damit klar an einer
// Stelle steht, was beim Oeffnen der Seite passiert. Geladen wird noch nichts: zuerst
// braucht es einen Namen.
function starteSeite() {
    // Beide Formulare melden "submit" bei Klick auf ihren Knopf und bei Enter im Feld.
    namensFormular.addEventListener("submit", uebernehmeNamen);
    sendeFormular.addEventListener("submit", sendeNachricht);
    // Den Cursor gleich ins Namensfeld setzen, damit man sofort tippen kann.
    namensFeld.focus();
}

// Liest den eingegebenen Namen, prueft ihn und wechselt bei Erfolg zum Chat. Wird vom
// Namensformular aufgerufen (Klick auf "Weiter" oder Enter).
function uebernehmeNamen(ereignis) {
    // Sonst wuerde der Browser das Formular abschicken und die Seite neu laden.
    ereignis.preventDefault();

    // trim() entfernt Leerzeichen am Anfang und Ende: aus "  Anna " wird "Anna", und ein
    // Name aus lauter Leerzeichen wird zu "" und faellt bei der naechsten Pruefung heraus.
    const eingegebenerName = namensFeld.value.trim();
    if (eingegebenerName === "") {
        namensFehler.textContent = "Bitte einen Namen eingeben.";
        return;
    }
    // maxlength im HTML verhindert laengere Eingaben schon beim Tippen. Diese Pruefung ist die
    // zweite Sicherung, falls das Attribut einmal fehlt oder umgangen wird.
    if (eingegebenerName.length > LAENGSTER_NAME) {
        namensFehler.textContent = "Der Name darf höchstens " + LAENGSTER_NAME + " Zeichen haben.";
        return;
    }

    benutzerName = eingegebenerName;
    zeigeChatBildschirm();
    ladeRaeume();
}

// Blendet die Namenseingabe aus und den Chat ein. Es gibt sie, damit der Wechsel zwischen
// den zwei Bildschirmen an einer Stelle steht.
function zeigeChatBildschirm() {
    namensBildschirm.hidden = true;
    chatBildschirm.hidden = false;
    // Auch der Name ist ein Text von einer Person, darum wie alles andere mit textContent.
    benutzerAnzeige.textContent = benutzerName;
    angemeldetAnzeige.hidden = false;
    eingabeFeld.focus();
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

// Laedt ALLE Raeume und zeigt sie als Liste an. Laeuft einmal, sobald der Name eingegeben ist.
// Bewusst alle und nicht nur die, in denen der Name Mitglied ist: ein frisch eingegebener Name
// ist nirgends Mitglied und saehe sonst eine leere Liste.
async function ladeRaeume() {
    const raeume = await holeJson("/api/rooms/all", "Die Raumliste");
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

// Wechselt die Anzeige auf einen anderen Raum: alten Stream schliessen, Verlauf laden,
// danach den Live-Stream des neuen Raums oeffnen.
async function waehleRaum(raum, knopf) {
    aktuelleRaumId = raum.id;
    markiereAktivenRaum(knopf);
    raumTitel.textContent = raum.name;
    zeigeFehler("");
    // Den Stream des alten Raums sofort schliessen. Sonst kaemen, waehrend der Verlauf
    // laedt, noch Nachrichten des alten Raums in die Liste des neuen.
    schliesseVerbindung();
    // Liste und Id-Sammlung gehoeren zum alten Raum. Beide leeren.
    nachrichtenListe.replaceChildren();
    angezeigteIds.clear();

    await ladeVerlauf(raum.id);

    // Gleiche Ueberlegung wie in ladeVerlauf: hat die Person waehrend des Wartens schon
    // einen anderen Raum gewaehlt, oeffnen wir fuer diesen alten Raum keinen Stream mehr.
    if (raum.id !== aktuelleRaumId) {
        return;
    }
    oeffneVerbindung(raum.id);
}

// Oeffnet die Live-Verbindung fuer einen Raum. Es gibt sie, damit neue Nachrichten sofort
// erscheinen, ohne dass die Seite nachfragen muss: der Server schiebt sie per SSE herein.
function oeffneVerbindung(raumId) {
    // Sicherheitshalber auch hier zuerst schliessen: so ist garantiert, dass nie zwei
    // Verbindungen gleichzeitig offen sind, egal von wo oeffneVerbindung aufgerufen wird.
    schliesseVerbindung();

    const adresse = "/stream?roomId=" + encodeURIComponent(raumId);
    // EventSource ist im Browser eingebaut. Er oeffnet eine lange GET-Anfrage und ruft fuer
    // jedes Ereignis, das der Server schickt, unsere Funktion auf. Reisst die Verbindung ab,
    // verbindet er sich SELBST neu und schickt dabei die zuletzt erhaltene Id im Header
    // Last-Event-ID mit - der chat-service liefert ab dort alles Verpasste nach.
    const verbindung = new EventSource(adresse);
    // "message" ist der Typ jedes Ereignisses, dem der Server keinen eigenen Namen gibt -
    // bei uns also jede Nachricht.
    verbindung.addEventListener("message", empfangeNachricht);
    verbindung.addEventListener("open", meldeVerbunden);
    verbindung.addEventListener("error", meldeVerbindungsproblem);
    aktuelleVerbindung = verbindung;
}

// Schliesst die offene Live-Verbindung, falls es eine gibt. Danach schickt dieser
// EventSource keine Ereignisse mehr und verbindet sich auch nicht mehr neu.
function schliesseVerbindung() {
    if (aktuelleVerbindung === null) {
        return;
    }
    aktuelleVerbindung.close();
    aktuelleVerbindung = null;
    zeigeStatus("");
}

// Wird fuer jede Nachricht aufgerufen, die ueber den Stream ankommt. Im Feld "data" steht
// die Nachricht als JSON-Text; JSON.parse macht daraus ein Objekt mit id, sender, text usw.
function empfangeNachricht(ereignis) {
    const nachricht = JSON.parse(ereignis.data);
    zeigeNachricht(nachricht);
}

// Wird aufgerufen, sobald die Verbindung steht - beim ersten Mal und nach jeder
// Neuverbindung. Eine eventuelle Meldung "verbinde neu" ist damit erledigt.
function meldeVerbunden() {
    zeigeStatus("");
}

// Wird aufgerufen, wenn die Verbindung abreisst oder nicht zustande kommt. Solange der
// Browser es selbst wieder versucht, zeigen wir nur an, was los ist. Erst wenn er aufgegeben
// hat, verbinden wir selbst neu (verbindeNeu).
function meldeVerbindungsproblem(ereignis) {
    // ereignis.target ist der EventSource, der den Fehler meldet. Wir nehmen ihn statt
    // aktuelleVerbindung, damit wir sicher den richtigen fragen.
    const verbindung = ereignis.target;
    zeigeStatus("Verbindung unterbrochen – verbinde neu …");

    // readyState sagt, was der EventSource jetzt tut. CONNECTING: er versucht es gleich
    // selbst wieder und schickt dabei Last-Event-ID mit - dann greifen wir NICHT ein, denn
    // ein neuer EventSource wuesste die letzte Id nicht.
    if (verbindung.readyState === EventSource.CONNECTING) {
        return;
    }
    // CLOSED: der Browser hat endgueltig aufgegeben. Das passiert, wenn die Antwort kein
    // Stream ist - etwa ein 502 vom Gateway, solange der chat-service neu startet. Von selbst
    // kaeme die Verbindung nie wieder. setTimeout ruft verbindeNeu erst nach der Wartezeit
    // auf, damit der chat-service Zeit zum Starten hat.
    const raumId = aktuelleRaumId;
    setTimeout(function () {
        verbindeNeu(verbindung, raumId);
    }, WARTEZEIT_NEUVERBINDUNG_MS);
}

// Verbindet nach einem endgueltigen Abbruch selbst neu: Verlauf nachladen, dann einen neuen
// Stream oeffnen. Es gibt sie, weil der Browser nach einer Fehlerantwort (z. B. 502) nicht
// mehr von selbst neu verbindet.
async function verbindeNeu(abgebrocheneVerbindung, raumId) {
    // Waehrend der Wartezeit kann die Person den Raum gewechselt haben. Dann hat waehleRaum
    // die abgebrochene Verbindung schon ersetzt, und hier ist nichts mehr zu tun - sonst
    // oeffneten wir einen Stream fuer einen Raum, der gar nicht mehr angezeigt wird.
    if (abgebrocheneVerbindung !== aktuelleVerbindung) {
        return;
    }
    // Eine Meldung vom letzten Versuch ("Verlauf konnte nicht geladen werden") wegraeumen.
    zeigeFehler("");

    // Der neue Stream startet ohne Last-Event-ID, also ab "jetzt". Was waehrend des Ausfalls
    // kam, holen wir darum aus dem Verlauf. Liste und Id-Sammlung leeren wir bewusst NICHT:
    // was schon angezeigt wird, faellt in zeigeNachricht ueber die Id heraus, und nur die
    // neuen Nachrichten werden unten angehaengt.
    await ladeVerlauf(raumId);

    // Hat die Person waehrend des Ladens den Raum gewechselt, nichts mehr oeffnen.
    if (abgebrocheneVerbindung !== aktuelleVerbindung) {
        return;
    }
    // Laeuft der chat-service noch nicht, scheitert auch dieser Stream mit CLOSED, und
    // meldeVerbindungsproblem plant den naechsten Versuch. So versucht es die Seite alle paar
    // Sekunden wieder, bis der Dienst zurueck ist.
    oeffneVerbindung(raumId);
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

// Fuegt EINE Nachricht unten an die Nachrichtenliste an, ausser sie wird schon angezeigt.
// Verlauf und Live-Stream benutzen beide diese Funktion, damit jede Nachricht auf dieselbe
// Weise - sicher und ohne Doppelte - auf die Seite kommt.
function zeigeNachricht(nachricht) {
    // Dieselbe Nachricht kann zweimal ankommen: einmal im Verlauf und gleich danach im
    // Stream, oder noch einmal beim Nachholen nach einer Neuverbindung. Die Id ist bei
    // beiden Wegen dieselbe, darum erkennen wir sie daran.
    if (angezeigteIds.has(nachricht.id)) {
        return;
    }
    angezeigteIds.add(nachricht.id);

    // Steht noch der Hinweis "Noch keine Nachrichten" da, muss er der ersten Nachricht weichen.
    entferneHinweis(nachrichtenListe);

    const eintrag = baueNachrichtenEintrag(nachricht);
    nachrichtenListe.appendChild(eintrag);

    // Ganz nach unten rollen, damit die neueste Nachricht sichtbar ist.
    nachrichtenListe.scrollTop = nachrichtenListe.scrollHeight;
}

// Baut den Listeneintrag fuer EINE Nachricht: oben Absender und Uhrzeit, darunter der Text.
// Eigene Nachrichten bekommen die Klasse "eigene", damit sie rechts und in anderer Farbe
// stehen (style.css). Es gibt sie, damit zeigeNachricht kurz bleibt.
function baueNachrichtenEintrag(nachricht) {
    const eintrag = document.createElement("li");
    eintrag.className = "nachricht";
    // Eigen ist eine Nachricht, wenn ihr Absender genau der eingegebene Name ist. Das ist nur
    // eine Anzeige-Hilfe: ohne Login kann sich auch jemand anderes denselben Namen geben.
    if (nachricht.sender === benutzerName) {
        eintrag.classList.add("eigene");
    }

    const kopf = document.createElement("div");
    kopf.className = "nachricht-kopf";
    const absender = document.createElement("span");
    absender.className = "absender";
    const uhrzeit = document.createElement("span");
    uhrzeit.className = "uhrzeit";
    const text = document.createElement("div");
    text.className = "nachricht-text";

    // textContent setzt die Zeichen als reinen Text ein, NIE innerHTML. innerHTML wuerde den
    // Text als HTML lesen: eine Nachricht wie <img src=x onerror=alert(1)> liefe dann als
    // Programm im Browser jeder Person, die den Raum offen hat (Cross-Site-Scripting, XSS).
    // Mit textContent erscheinen genau diese Zeichen einfach als Text.
    absender.textContent = nachricht.sender;
    uhrzeit.textContent = formatiereUhrzeit(nachricht.sentAt);
    text.textContent = nachricht.text;

    kopf.appendChild(absender);
    kopf.appendChild(uhrzeit);
    eintrag.appendChild(kopf);
    eintrag.appendChild(text);
    return eintrag;
}

// Macht aus dem Zeitpunkt des Servers eine Uhrzeit "HH:MM" in der Ortszeit des Browsers.
// Der Server schickt sentAt als Text in UTC, z. B. "2026-12-17T10:28:10.331Z". Angezeigt
// werden soll die Zeit, die bei der Person auf der Uhr steht (im Winter in der Schweiz
// also 11:28, nicht 10:28).
function formatiereUhrzeit(zeitpunktText) {
    // TODO Übung: aus zeitpunktText ein Datum machen und es als "HH:MM" in Ortszeit zurückgeben.
    // Bis die Übung geloest ist, steht statt der Uhrzeit sichtbar "--:--".
    return "--:--";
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
        sender: benutzerName,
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

// Zeigt den Zustand der Live-Verbindung unter dem Raumtitel. Ein leerer Text blendet die
// Zeile aus. Getrennt von der Fehlerzeile, damit ein Sende-Fehler nicht von einer
// Verbindungsmeldung ueberschrieben wird (und umgekehrt).
function zeigeStatus(meldung) {
    verbindungsStatus.textContent = meldung;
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
