# Bullshit Bingo

A multiplayer buzzword bingo that runs in the browser on Android, iPhone and desktop. Players don't need an account, just the link. The user interface is in German.

## How it works

1. **Create a room:** The admin enters a room name and their own name and picks a card size (3×3, 4×4 or 5×5).
2. **Share the link:** The admin sends the room link (e.g. `https://your-server.example/#r-abc123`) to everyone.
3. **Write cards:** Every player fills in their own card with buzzwords (up to 50 characters each).
4. **Deal:** Once everyone is done, the admin deals the cards. Each player randomly receives someone else's card, with the fields reshuffled. Nobody ever gets their own card.
5. **Mark:** When a buzzword comes up, tap the field. Everyone sees the others' progress live.
6. **Win:** The first player to mark every field on their card wins. The server decides who was first.
7. **New round:** The admin can start a new round. Previous entries are kept so players can edit them.

On a phone, the page can be added to the home screen (iPhone: Share menu in Safari, Android: Chrome menu) and then starts like an app with its own icon.

## Phrase suggestions

While filling in a card, players can reuse phrases instead of typing them:

- **"Phrasen wählen" (pick phrases):** A floating button opens a bottom sheet listing known phrases, with search. Tapping a phrase puts it into the highlighted field; tapping it again removes it.
- **Auto-fill:** A button fills all empty fields with suggestions.

Suggestions come, in this order, from:
1. Phrases other players have already put on a finished card in the **current round** of the same room
2. Phrases from **earlier rounds** of the same room
3. The most popular phrases from **all games on this server** (weighted by how often they were played)
4. A built-in default list, only if the above are not enough

A badge shows how often a phrase has been used when that is more than once. The server remembers phrases only from cards that were actually dealt, up to 3,000 distinct phrases; the least used ones are dropped first.

### Fuzzy matching

Phrases that differ only in spelling are treated as the same phrase: case, punctuation, hyphens, spaces, accents, `ß`/`ss` and small typos are ignored (e.g. "Synergien" = "synergie", "Win-Win" = "win win", "Road-Map" = "Roadmap"). The number of tolerated typos grows with the phrase length. Numbers must match exactly, so "Phase 1" and "Phase 2" stay different.

Fuzzy matching is used to merge and count phrases in the server's memory, to avoid duplicate suggestions, and to prevent near-identical phrases on the same card (the app marks them in red and the server rejects them). The logic lives in `public/fuzzy.js` and is shared by server and client.

## Running locally

Requires [Node.js](https://nodejs.org) 18 or newer.

```bash
npm install
npm start
```

Then open http://localhost:3000. Other devices on the same network can join via your machine's IP address, e.g. `http://192.168.0.23:3000`.

## Self-hosting

The server listens on port 3000 (configurable with `PORT`). Put a reverse proxy with HTTPS in front of it. The proxy **must forward WebSockets**; otherwise the page loads but nothing updates live (the dot in the top right corner stays red and blinks).

### systemd

```bash
sudo useradd --system --home /opt/bullshit-bingo bingo
sudo git clone https://github.com/DrVanSteiner/bullshit-bingo.git /opt/bullshit-bingo
cd /opt/bullshit-bingo && sudo npm ci --omit=dev
sudo cp deploy/bullshit-bingo.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now bullshit-bingo
```

Check: `curl http://127.0.0.1:3000/healthz` should return `ok`. Logs: `journalctl -u bullshit-bingo -f`.
If `node` is not at `/usr/bin/node`, adjust `ExecStart` in the service file (see `which node`).

Update to the latest version:

```bash
cd /opt/bullshit-bingo && sudo git pull && sudo npm ci --omit=dev && sudo systemctl restart bullshit-bingo
```

Rooms and the phrase memory survive restarts.

### Reverse proxy

- **nginx:** see `deploy/nginx.conf` (with HTTPS and an HTTP → HTTPS redirect). Set your domain and certificate paths.
- **Caddy:** see `deploy/Caddyfile`. Set your domain; Caddy obtains the certificate automatically.

The game also works without HTTPS, but installing it to the home screen and the native share button require HTTPS on phones.

The app builds invitation links from the address it was opened with, so no base URL needs to be configured. It must be served from the root of a (sub)domain, not from a sub-path.

## Configuration

| Variable    | Default        | Description                                        |
|-------------|----------------|----------------------------------------------------|
| `PORT`      | `3000`         | Port the server listens on                         |
| `DATA_FILE` | `./data.json`  | File where rooms and the phrase memory are stored  |

Rooms without activity are deleted after 7 days. The phrase memory is kept.

## Project structure

```
server.js                    Server: serves the app and manages rooms over WebSocket
public/index.html            The complete app (HTML, CSS, JavaScript)
public/fuzzy.js              Fuzzy phrase matching, shared by server and app
public/manifest.webmanifest  Makes the page installable as an app
public/*.png                 App icons
deploy/                      systemd service, nginx and Caddy templates
```

The game logic (admin rights, dealing, winner) runs on the server. Players never see another player's card or marks; only the phrases of finished cards in the current round appear as suggestions. The page loads no external fonts or scripts.

## Security notes

- Each player gets a random token stored in the browser to rejoin a room after reloading. There are no passwords.
- Anyone with the room link can join the room.
- Messages per connection are rate-limited, and room codes and inputs are validated on the server.

## License

MIT
