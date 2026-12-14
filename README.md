# Bullshit-Bingo

Ein Bullshit-Bingo für Gruppen, das im Browser auf Android, iPhone und am Rechner läuft. Mitspieler brauchen kein Konto, nur den Link.

## So funktioniert's

1. **Raum erstellen:** Der Admin gibt einen Raumnamen und seinen Namen ein und wählt die Kartengröße (3×3, 4×4 oder 5×5).
2. **Link teilen:** Der Admin schickt den Link (z. B. `https://dein-server.de/#r-abc123`) an alle.
3. **Karten schreiben:** Jeder Teilnehmer füllt eine eigene Karte mit Floskeln aus. Für leere Felder gibt es Vorschläge.
4. **Verteilen:** Sobald alle fertig sind, verteilt der Admin die Karten. Jeder bekommt zufällig die Karte von jemand anderem, mit neu gemischten Feldern.
5. **Abstreichen:** Fällt eine Floskel, tippt man das Feld an. Alle sehen live, wie weit die anderen sind.
6. **Gewinnen:** Wer zuerst die ganze Karte abgestrichen hat, gewinnt. Der Server entscheidet, wer zuerst war.
7. **Neue Runde:** Der Admin kann eine neue Runde starten. Die alten Begriffe bleiben zum Bearbeiten erhalten.

Auf dem Handy kann man die Seite über „Zum Home-Bildschirm hinzufügen“ (iPhone: Teilen-Menü in Safari, Android: Chrome-Menü) wie eine App mit eigenem Icon starten.

## Lokal starten

Voraussetzung: [Node.js](https://nodejs.org) ab Version 18.

```bash
npm install
npm start
```

Dann http://localhost:3000 öffnen. Andere Geräte im selben WLAN erreichen das Spiel über die IP-Adresse deines Rechners, z. B. `http://192.168.0.23:3000`.

## Online stellen

Das Spiel ist ein einzelner Node.js-Server (Webseite + WebSocket). Er läuft bei jedem Anbieter, der Node.js unterstützt.

**Beispiel Render.com (kostenloser Tarif):**
1. Bei render.com mit GitHub anmelden.
2. *New → Web Service* wählen und dieses Repository auswählen.
3. Build Command: `npm install`, Start Command: `npm start`.
4. Nach dem Deploy bekommst du eine Adresse wie `https://bullshit-bingo.onrender.com`.

Hinweis: Im kostenlosen Tarif schläft der Server nach einiger Zeit ohne Besucher ein. Der erste Aufruf dauert dann etwa eine Minute. Außerdem gehen beim Neustart gespeicherte Räume verloren. Für eine Spielrunde ist das egal.

Andere Möglichkeiten: Railway, Fly.io, ein eigener VPS oder ein Raspberry Pi.

## Auf dem eigenen Server

Der Server lauscht auf Port 3000 (änderbar mit `PORT`). Davor gehört ein Reverse Proxy mit HTTPS. Wichtig: Der Proxy muss WebSockets durchreichen, sonst lädt die Seite, aber nichts passiert live.

### Variante A: Docker

```bash
git clone https://github.com/DrVanSteiner/bullshit-bingo.git
cd bullshit-bingo
docker compose up -d --build
```

Die Räume liegen im Volume `bingo-data`. Update: `git pull && docker compose up -d --build`.

### Variante B: systemd mit Node.js

```bash
sudo useradd --system --home /opt/bullshit-bingo bingo
sudo git clone https://github.com/DrVanSteiner/bullshit-bingo.git /opt/bullshit-bingo
cd /opt/bullshit-bingo && sudo npm ci --omit=dev
sudo cp deploy/bullshit-bingo.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now bullshit-bingo
```

Prüfen: `curl http://127.0.0.1:3000/healthz` sollte `ok` liefern. Logs: `journalctl -u bullshit-bingo -f`.
Falls `node` nicht unter `/usr/bin/node` liegt, `ExecStart` in der Service-Datei anpassen (`which node`).

### Reverse Proxy

- **Caddy:** `deploy/Caddyfile`. Domain eintragen, fertig, HTTPS kommt automatisch.
- **nginx:** `deploy/nginx.conf`. Domain eintragen, danach HTTPS mit certbot.

Ohne HTTPS funktioniert das Spiel auch, aber „Zum Home-Bildschirm hinzufügen“ als App und der Teilen-Knopf brauchen auf dem Handy HTTPS.

## Einstellungen

| Variable    | Standard              | Bedeutung                                 |
|-------------|-----------------------|-------------------------------------------|
| `PORT`      | `3000`                | Port des Servers                          |
| `DATA_FILE` | `./data.json`         | Datei, in der die Räume gespeichert werden |

Räume ohne Aktivität werden nach 7 Tagen automatisch gelöscht.

## Aufbau

```
server.js                 Server: liefert die Seite aus, verwaltet Räume per WebSocket
public/index.html         Die komplette App (HTML, CSS, JavaScript)
public/manifest.webmanifest  Damit die Seite als App installiert werden kann
public/*.png              App-Icons
Dockerfile, docker-compose.yml   Betrieb mit Docker
deploy/                   systemd-Service, nginx- und Caddy-Vorlagen
```

Die Spiellogik (wer ist Admin, Verteilen, Gewinner) liegt auf dem Server. Spieler sehen die Karten der anderen nicht. Die Seite lädt keine externen Schriften oder Skripte.

## Lizenz

MIT
