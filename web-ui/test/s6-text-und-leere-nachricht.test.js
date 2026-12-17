// Tests zu S6: Eine Nachricht mit HTML steht als Text da und wird nicht ausgefuehrt, und eine
// leere Nachricht laesst sich nicht senden. (Den Umbruch langer Woerter kann jsdom nicht
// pruefen, weil es keine Seite zeichnet - der bleibt ein Handgriff im Browser.)

const { test } = require("node:test");
const assert = require("node:assert/strict");
const hilfe = require("./testseite.js");

// Der Text aus dem Aufgabenblatt. Mit innerHTML entstuende daraus ein <img>-Element, dessen
// onerror im Browser alert(1) ausfuehrt.
const GEFAEHRLICHER_TEXT = "<img src=x onerror=alert(1)>";

// Kommt der gefaehrliche Text aus dem Verlauf, muss er woertlich dastehen, und es darf kein
// <img>-Element entstehen. Das <img> ist der eigentliche Beweis: jsdom laedt keine Bilder und
// wuerde onerror nie ausloesen - aber ohne Element gibt es auch nichts, was ausloesen koennte.
test("S6: HTML aus dem Verlauf erscheint als Text, kein Element entsteht", async function () {
    const seite = hilfe.ladeSeite();
    seite.verlauf = [hilfe.baueNachricht("id-1", "mallory", GEFAEHRLICHER_TEXT)];

    await hilfe.meldeAn(seite, "Anna");
    await hilfe.waehleRaum(seite, "Allgemein");

    const texte = hilfe.angezeigteTexte(seite);
    const bildImChat = seite.dokument.querySelector("#nachrichten-liste img");
    assert.deepEqual(texte, [GEFAEHRLICHER_TEXT]);
    assert.equal(bildImChat, null);
    assert.equal(seite.alarme, 0);
});

// Derselbe Text ueber den Live-Stream: auch dieser Weg muss sicher sein.
test("S6: HTML aus dem Stream erscheint als Text, kein Element entsteht", async function () {
    const seite = hilfe.ladeSeite();
    await hilfe.meldeAn(seite, "Anna");
    await hilfe.waehleRaum(seite, "Allgemein");

    const verbindung = hilfe.letzteVerbindung();
    verbindung.empfange(hilfe.baueNachricht("id-2", "mallory", GEFAEHRLICHER_TEXT));

    const texte = hilfe.angezeigteTexte(seite);
    const bildImChat = seite.dokument.querySelector("#nachrichten-liste img");
    assert.deepEqual(texte, [GEFAEHRLICHER_TEXT]);
    assert.equal(bildImChat, null);
});

// Auch Absender und Raumname kommen von Personen. Ein Absender mit HTML darf ebenfalls kein
// Element erzeugen.
test("S6: HTML im Absender erscheint als Text", async function () {
    const seite = hilfe.ladeSeite();
    seite.verlauf = [hilfe.baueNachricht("id-3", "<b>fett</b>", "Hallo")];

    await hilfe.meldeAn(seite, "Anna");
    await hilfe.waehleRaum(seite, "Allgemein");

    const absender = seite.dokument.querySelector("#nachrichten-liste .absender");
    const fettImChat = seite.dokument.querySelector("#nachrichten-liste b");
    assert.equal(absender.textContent, "<b>fett</b>");
    assert.equal(fettImChat, null);
});

// Eine leere Nachricht oder eine aus lauter Leerzeichen darf keinen POST ausloesen.
test("S6: leere Nachricht wird nicht gesendet", async function () {
    const seite = hilfe.ladeSeite();
    await hilfe.meldeAn(seite, "Anna");
    await hilfe.waehleRaum(seite, "Allgemein");

    await hilfe.sende(seite, "");
    await hilfe.sende(seite, "     ");

    let anzahlPost = 0;
    for (const anfrage of seite.anfragen) {
        if (anfrage.adresse === "/api/messages") {
            anzahlPost = anzahlPost + 1;
        }
    }
    assert.equal(anzahlPost, 0);
});

// Gegenstueck zum Test oben: eine echte Nachricht loest genau einen POST aus, mit dem
// eingegebenen Namen als Absender. Ohne diesen Test koennte "kein POST" auch heissen, dass
// Senden ueberhaupt nie funktioniert.
test("S6: echte Nachricht wird gesendet, mit dem eingegebenen Namen", async function () {
    const seite = hilfe.ladeSeite();
    await hilfe.meldeAn(seite, "Anna");
    await hilfe.waehleRaum(seite, "Allgemein");

    await hilfe.sende(seite, "Hallo zusammen");

    const postAnfragen = [];
    for (const anfrage of seite.anfragen) {
        if (anfrage.adresse === "/api/messages") {
            postAnfragen.push(anfrage);
        }
    }
    assert.equal(postAnfragen.length, 1);
    const koerper = JSON.parse(postAnfragen[0].einstellungen.body);
    assert.equal(koerper.sender, "Anna");
    assert.equal(koerper.text, "Hallo zusammen");
});
