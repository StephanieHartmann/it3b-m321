# Ein kleines Image nur fuer die Tests der Oberflaeche. Es bringt Node und jsdom mit, damit
# auf dem eigenen Rechner weder Node noch npm installiert sein muessen - und damit nie ein
# Ordner node_modules im Repo landen kann (S8).
#
# Bauen und starten (aus dem Wurzelordner des Repos, so steht es auch im README):
#   docker build -t m321-web-ui-test -f web-ui/test/Dockerfile web-ui
#   docker run --rm m321-web-ui-test
#
# "web-ui" am Ende von docker build ist der Ordner, den Docker in das Image kopieren darf.
# Die Tests pruefen damit genau die Dateien, die auch das Gateway ausliefert.

FROM node:22-alpine

# jsdom ist eine Nachbildung des Browsers fuer Node: Es kennt document, Elemente,
# textContent und Ereignisse - genug, um index.html und app.js ohne Browser zu laden.
# Installiert wird es in einen eigenen Ordner im Image, getrennt von unserem Code.
# Die feste Version sorgt dafuer, dass die Tests in einem Jahr noch gleich laufen.
WORKDIR /werkzeug
RUN npm install --no-audit --no-fund jsdom@25.0.1

# require("jsdom") in den Tests sucht normalerweise nur in node_modules neben der Testdatei.
# NODE_PATH sagt Node, dass es zusaetzlich hier nachsehen soll.
ENV NODE_PATH=/werkzeug/node_modules

# Unseren Code (index.html, app.js, style.css und die Tests) ins Image kopieren.
WORKDIR /app
COPY . /app

# node --test ist der eingebaute Test-Runner von Node, ohne Zusatzpaket. Er fuehrt alle
# Dateien aus, die auf .test.js enden, und meldet am Ende, wie viele grün und rot sind.
CMD ["sh", "-c", "node --test test/*.test.js"]
