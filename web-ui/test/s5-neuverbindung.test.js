// Tests zu S5: Die Seite zeigt, dass die Verbindung weg ist, verbindet sich selbst neu und
// zeigt danach alle Nachrichten, keine doppelt. Die Verbindung ist eine Attrappe (siehe
// testseite.js): der Test bestimmt, wann sie abbricht und in welchem Zustand.

const { test } = require("node:test");
const assert = require("node:assert/strict");
const hilfe = require("./testseite.js");

const CONNECTING = hilfe.AttrappeEventSource.CONNECTING;
const CLOSED = hilfe.AttrappeEventSource.CLOSED;

// Bereitet eine Seite vor, auf der Anna im Raum "Allgemein" ist, mit einer offenen Verbindung
// und einer Nachricht aus dem Verlauf. Gibt die Seite zurueck.
async function seiteMitOffenerVerbindung() {
    const seite = hilfe.ladeSeite();
    seite.verlauf = [hilfe.baueNachricht("id-1", "ben", "erste")];
    await hilfe.meldeAn(seite, "Anna");
    await hilfe.waehleRaum(seite, "Allgemein");
    const verbindung = hilfe.letzteVerbindung();
    verbindung.oeffne();
    return seite;
}

// Versucht es der Browser selbst wieder (CONNECTING), zeigt die Seite den Abbruch an, oeffnet
// aber KEINE eigene Verbindung - sonst ginge die Last-Event-ID verloren.
test("S5: bei CONNECTING nur anzeigen, nicht selbst neu verbinden", async function () {
    const seite = await seiteMitOffenerVerbindung();
    const verbindung = hilfe.letzteVerbindung();

    verbindung.brichAb(CONNECTING);

    assert.match(hilfe.statusText(seite), /verbinde neu/);
    assert.equal(hilfe.AttrappeEventSource.alle.length, 1);
    assert.equal(seite.geplanteAufrufe.length, 0);
});

// Verbindet der Browser selbst neu, verschwindet die Meldung wieder, sobald die Verbindung
// steht. Nachgeholte Nachrichten, die schon da sind, erscheinen nicht doppelt.
test("S5: nach Neuverbindung des Browsers Meldung weg, keine Doppelten", async function () {
    const seite = await seiteMitOffenerVerbindung();
    const verbindung = hilfe.letzteVerbindung();
    verbindung.empfange(hilfe.baueNachricht("id-2", "ben", "zweite"));

    verbindung.brichAb(CONNECTING);
    verbindung.oeffne();
    // Der Server holt ab der Last-Event-ID nach; dabei kann eine Nachricht noch einmal kommen.
    verbindung.empfange(hilfe.baueNachricht("id-2", "ben", "zweite"));
    verbindung.empfange(hilfe.baueNachricht("id-3", "ben", "dritte"));

    assert.equal(hilfe.statusText(seite), "");
    assert.deepEqual(hilfe.angezeigteTexte(seite), ["erste", "zweite", "dritte"]);
});

// Hat der Browser aufgegeben (CLOSED, z. B. 502 vom Gateway), plant die Seite selbst einen
// neuen Versuch, laedt dabei den Verlauf und oeffnet eine neue Verbindung. Was waehrend des
// Ausfalls kam, steht danach in der Liste, jede Nachricht genau einmal.
test("S5: bei CLOSED selbst neu verbinden, verpasste Nachrichten genau einmal", async function () {
    const seite = await seiteMitOffenerVerbindung();
    const alteVerbindung = hilfe.letzteVerbindung();
    alteVerbindung.empfange(hilfe.baueNachricht("id-2", "ben", "zweite"));

    alteVerbindung.brichAb(CLOSED);

    // Die Seite zeigt den Abbruch und hat einen neuen Versuch geplant.
    assert.match(hilfe.statusText(seite), /verbinde neu/);
    assert.equal(seite.geplanteAufrufe.length, 1);

    // Waehrend des Ausfalls kamen zwei Nachrichten dazu. Der Verlauf liefert, wie der echte
    // Server, die neueste zuerst - und enthaelt auch die schon angezeigten.
    seite.verlauf = [
        hilfe.baueNachricht("id-4", "ben", "vierte"),
        hilfe.baueNachricht("id-3", "ben", "dritte"),
        hilfe.baueNachricht("id-2", "ben", "zweite"),
        hilfe.baueNachricht("id-1", "ben", "erste")
    ];
    // Die Wartezeit ist um: den geplanten Aufruf ausfuehren.
    seite.geplanteAufrufe[0]();
    await hilfe.warteBisRuhig();

    const neueVerbindung = hilfe.letzteVerbindung();
    assert.equal(hilfe.AttrappeEventSource.alle.length, 2);
    assert.notEqual(neueVerbindung, alteVerbindung);
    assert.equal(alteVerbindung.readyState, CLOSED);
    assert.deepEqual(hilfe.angezeigteTexte(seite), ["erste", "zweite", "dritte", "vierte"]);

    // Steht die neue Verbindung, ist die Meldung weg, und neue Nachrichten kommen wieder live.
    neueVerbindung.oeffne();
    neueVerbindung.empfange(hilfe.baueNachricht("id-5", "ben", "fuenfte"));
    assert.equal(hilfe.statusText(seite), "");
    assert.deepEqual(hilfe.angezeigteTexte(seite), ["erste", "zweite", "dritte", "vierte", "fuenfte"]);
});

// Laeuft der chat-service beim ersten Versuch noch nicht, scheitert auch die neue Verbindung
// mit CLOSED. Dann plant die Seite den naechsten Versuch - sie gibt nicht auf.
test("S5: scheitert der Neuversuch, folgt der naechste", async function () {
    const seite = await seiteMitOffenerVerbindung();
    hilfe.letzteVerbindung().brichAb(CLOSED);

    seite.geplanteAufrufe[0]();
    await hilfe.warteBisRuhig();
    hilfe.letzteVerbindung().brichAb(CLOSED);

    assert.equal(seite.geplanteAufrufe.length, 2);
    assert.match(hilfe.statusText(seite), /verbinde neu/);
});

// Wechselt die Person waehrend der Wartezeit den Raum, darf der geplante Versuch keinen Stream
// fuer den alten Raum mehr oeffnen. Es bleibt genau die Verbindung des neuen Raums.
test("S5: Raumwechsel waehrend der Wartezeit, kein Stream fuer den alten Raum", async function () {
    const seite = await seiteMitOffenerVerbindung();
    hilfe.letzteVerbindung().brichAb(CLOSED);

    await hilfe.waehleRaum(seite, "Projekt");
    const verbindungProjekt = hilfe.letzteVerbindung();
    const anzahlVorher = hilfe.AttrappeEventSource.alle.length;

    seite.geplanteAufrufe[0]();
    await hilfe.warteBisRuhig();

    assert.equal(hilfe.AttrappeEventSource.alle.length, anzahlVorher);
    assert.equal(hilfe.letzteVerbindung(), verbindungProjekt);
    assert.match(verbindungProjekt.url, /22222222-2222-2222-2222-222222222222/);
});
