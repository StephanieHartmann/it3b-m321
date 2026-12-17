// Gemeinsame Hilfen fuer die Tests der Oberflaeche. Sie laden die echte index.html und die
// echte app.js in jsdom (eine Browser-Nachbildung) und ersetzen nur das, was einen Server
// braeuchte: fetch und EventSource. So pruefen die Tests genau den Code, den das Gateway
// ausliefert, ohne dass ein chat-service laufen muss.

const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

// Der Ordner web-ui, eine Ebene ueber diesem Testordner.
const ORDNER_DER_SEITE = path.join(__dirname, "..");

// Der eine Raum, den die Attrappe von /api/rooms/all zurueckgibt.
const TESTRAUM = {
    id: "11111111-1111-1111-1111-111111111111",
    name: "Allgemein",
    createdBy: "lehrperson",
    createdAt: "2026-12-17T10:00:00Z"
};

// Ein zweiter Raum fuer Tests mit Raumwechsel.
const ZWEITER_RAUM = {
    id: "22222222-2222-2222-2222-222222222222",
    name: "Projekt",
    createdBy: "lehrperson",
    createdAt: "2026-12-17T10:00:00Z"
};

// Baut eine Nachricht im selben Format, wie sie der chat-service schickt. Es gibt sie, damit
// ein Test nur angeben muss, was ihn interessiert: Id, Absender und Text.
function baueNachricht(id, sender, text) {
    const nachricht = {
        id: id,
        roomId: TESTRAUM.id,
        sender: sender,
        text: text,
        sentAt: "2026-12-17T10:00:00Z"
    };
    return nachricht;
}

// Attrappe fuer den EventSource des Browsers. Sie baut keine Verbindung auf, merkt sich aber
// alles, was app.js mit ihr macht, und der Test kann Ereignisse von Hand ausloesen:
// eine Nachricht empfangen, die Verbindung oeffnen oder abbrechen lassen.
class AttrappeEventSource {

    // Wird von app.js mit "new EventSource(adresse)" aufgerufen.
    constructor(adresse) {
        this.url = adresse;
        // Ein echter EventSource beginnt im Zustand CONNECTING.
        this.readyState = AttrappeEventSource.CONNECTING;
        // Zu jedem Ereignisnamen ("message", "open", "error") die angemeldeten Funktionen.
        this.zuhoerer = {};
        // Jede neue Attrappe in die Liste, damit der Test sie spaeter findet und zaehlen kann.
        AttrappeEventSource.alle.push(this);
    }

    // Wie beim echten EventSource: merkt sich eine Funktion fuer ein Ereignis.
    addEventListener(ereignisName, funktion) {
        if (this.zuhoerer[ereignisName] === undefined) {
            this.zuhoerer[ereignisName] = [];
        }
        this.zuhoerer[ereignisName].push(funktion);
    }

    // Wie beim echten EventSource: danach kommt nichts mehr.
    close() {
        this.readyState = AttrappeEventSource.CLOSED;
    }

    // Fuer den Test: ruft alle Funktionen auf, die app.js fuer dieses Ereignis angemeldet hat.
    melde(ereignisName, ereignis) {
        const funktionen = this.zuhoerer[ereignisName];
        if (funktionen === undefined) {
            return;
        }
        for (const funktion of funktionen) {
            funktion(ereignis);
        }
    }

    // Fuer den Test: die Verbindung steht.
    oeffne() {
        this.readyState = AttrappeEventSource.OPEN;
        const ereignis = { target: this };
        this.melde("open", ereignis);
    }

    // Fuer den Test: der Server schickt eine Nachricht, als JSON-Text im Feld data - genau
    // wie der echte Stream.
    empfange(nachricht) {
        const ereignis = {
            data: JSON.stringify(nachricht),
            lastEventId: nachricht.id,
            target: this
        };
        this.melde("message", ereignis);
    }

    // Fuer den Test: die Verbindung reisst ab. neuerZustand ist CONNECTING (der Browser
    // versucht es selbst wieder) oder CLOSED (der Browser hat aufgegeben).
    brichAb(neuerZustand) {
        this.readyState = neuerZustand;
        const ereignis = { target: this };
        this.melde("error", ereignis);
    }
}

// Dieselben Zahlen wie beim echten EventSource. app.js vergleicht mit EventSource.CONNECTING.
AttrappeEventSource.CONNECTING = 0;
AttrappeEventSource.OPEN = 1;
AttrappeEventSource.CLOSED = 2;
AttrappeEventSource.alle = [];

// Baut eine Antwort, wie fetch sie liefert: ok, status und json(). Mehr braucht app.js nicht.
function baueAntwort(status, daten) {
    const antwort = {
        ok: status >= 200 && status < 300,
        status: status,
        json: async function () {
            return daten;
        }
    };
    return antwort;
}

// Baut die Attrappe fuer fetch. Sie antwortet wie der chat-service hinter dem Gateway und
// merkt sich jede Anfrage in seite.anfragen, damit der Test sie pruefen kann.
function baueFetchAttrappe(seite) {
    async function attrappeFetch(adresse, einstellungen) {
        const anfrage = {
            adresse: adresse,
            einstellungen: einstellungen
        };
        seite.anfragen.push(anfrage);

        if (adresse === "/api/rooms/all") {
            return baueAntwort(200, [TESTRAUM, ZWEITER_RAUM]);
        }
        if (adresse.startsWith("/api/messages?roomId=")) {
            // Wie der echte Server: neueste Nachricht zuerst. seite.verlauf kann ein Test
            // jederzeit aendern, z. B. um neue Nachrichten "waehrend eines Ausfalls" zu spielen.
            return baueAntwort(200, seite.verlauf);
        }
        if (adresse === "/api/messages") {
            return baueAntwort(202, {});
        }
        return baueAntwort(404, {});
    }
    return attrappeFetch;
}

// Laedt index.html und app.js in jsdom und setzt die Attrappen ein. Gibt ein Objekt zurueck,
// ueber das der Test die Seite bedient und pruefen kann.
function ladeSeite() {
    const html = fs.readFileSync(path.join(ORDNER_DER_SEITE, "index.html"), "utf8");
    const skript = fs.readFileSync(path.join(ORDNER_DER_SEITE, "app.js"), "utf8");

    // "outside-only": jsdom fuehrt die <script>-Zeile aus index.html NICHT selbst aus. Wir
    // fuehren app.js weiter unten von Hand aus, NACHDEM die Attrappen eingesetzt sind.
    const dom = new JSDOM(html, {
        url: "http://localhost:8080/",
        runScripts: "outside-only"
    });

    const seite = {
        fenster: dom.window,
        dokument: dom.window.document,
        anfragen: [],
        verlauf: [],
        geplanteAufrufe: [],
        alarme: 0
    };

    AttrappeEventSource.alle = [];
    dom.window.fetch = baueFetchAttrappe(seite);
    dom.window.EventSource = AttrappeEventSource;
    // setTimeout wartet hier nicht wirklich, sondern merkt sich die Funktion. Der Test ruft
    // sie selbst auf, wenn er so weit ist - so dauert kein Test drei echte Sekunden.
    dom.window.setTimeout = function (funktion) {
        seite.geplanteAufrufe.push(funktion);
    };
    // Wuerde ein eingeschleustes Script alert() aufrufen, zaehlen wir das hier.
    dom.window.alert = function () {
        seite.alarme = seite.alarme + 1;
    };

    dom.window.eval(skript);
    return seite;
}

// Wartet, bis app.js mit allem fertig ist, was es gerade angestossen hat. Die Attrappen
// antworten sofort, aber app.js wartet mit "await" darauf - das laeuft erst, wenn der
// aktuelle Testcode die Kontrolle abgibt. setImmediate gibt sie ab, bis alles erledigt ist.
function warteBisRuhig() {
    return new Promise(function (fertig) {
        setImmediate(fertig);
    });
}

// Gibt einen Namen ein und klickt auf "Weiter", wie eine Person auf Bildschirm 1.
async function meldeAn(seite, name) {
    const feld = seite.dokument.getElementById("namens-feld");
    const formular = seite.dokument.getElementById("namens-formular");
    feld.value = name;
    const ereignis = new seite.fenster.Event("submit", { cancelable: true });
    formular.dispatchEvent(ereignis);
    await warteBisRuhig();
}

// Klickt in der Raumliste auf den Raum mit diesem Namen.
async function waehleRaum(seite, raumName) {
    const knoepfe = seite.dokument.querySelectorAll("#raum-liste button");
    for (const knopf of knoepfe) {
        if (knopf.textContent === raumName) {
            knopf.click();
        }
    }
    await warteBisRuhig();
}

// Schreibt einen Text ins Eingabefeld und schickt das Formular ab, wie Enter oder "Senden".
async function sende(seite, text) {
    const feld = seite.dokument.getElementById("eingabe-feld");
    const formular = seite.dokument.getElementById("sende-formular");
    feld.value = text;
    const ereignis = new seite.fenster.Event("submit", { cancelable: true });
    formular.dispatchEvent(ereignis);
    await warteBisRuhig();
}

// Liefert die Texte aller angezeigten Nachrichten, von oben nach unten.
function angezeigteTexte(seite) {
    const elemente = seite.dokument.querySelectorAll("#nachrichten-liste .nachricht-text");
    const texte = [];
    for (const element of elemente) {
        texte.push(element.textContent);
    }
    return texte;
}

// Liefert den Text der Statuszeile unter dem Raumtitel.
function statusText(seite) {
    const statusZeile = seite.dokument.getElementById("verbindungs-status");
    return statusZeile.textContent;
}

// Die zuletzt geoeffnete Attrappe, also die Verbindung, die app.js gerade benutzt.
function letzteVerbindung() {
    const anzahl = AttrappeEventSource.alle.length;
    return AttrappeEventSource.alle[anzahl - 1];
}

module.exports = {
    AttrappeEventSource,
    TESTRAUM,
    ZWEITER_RAUM,
    baueNachricht,
    ladeSeite,
    warteBisRuhig,
    meldeAn,
    waehleRaum,
    sende,
    angezeigteTexte,
    statusText,
    letzteVerbindung
};
