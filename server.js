// Bullshit-Bingo – kleiner Server: liefert die Web-App aus und hält die Räume live per WebSocket.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const Fuzzy = require('./public/fuzzy.js');

const PORT = process.env.PORT || 3000;
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data.json');
const PUB = path.join(__dirname, 'public');
const ROOM_TTL = 7 * 24 * 3600 * 1000; // Räume ohne Aktivität werden nach 7 Tagen gelöscht
const MAX_ROOMS = 5000;
const MAX_PLAYERS = 40;
const MAX_PHRASE = 50; // maximale Zeichen pro Phrase

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json',
};

// ---------- Speicher ----------
// Objekte ohne Prototyp, damit Schlüssel wie "constructor" oder "__proto__" harmlos sind
const dict = o => Object.assign(Object.create(null), o || {});
let rooms = dict();
// Phrasen-Gedächtnis aus gespielten Karten: kleingeschrieben -> { text, count, last }
let phrases = dict();
try {
  const d = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  if (d && d.rooms) { rooms = dict(d.rooms); phrases = dict(d.phrases); }
  else rooms = dict(d); // altes Dateiformat: nur Räume
  for (const r of Object.values(rooms)) { r.players = dict(r.players); r.cards = dict(r.cards); }
} catch { rooms = dict(); phrases = dict(); }
// Gedächtnis unscharf zusammenführen: ähnliche Schreibweisen werden ein Eintrag (auch für ältere Daten)
let phraseIndex;
function rebuildPhrases() {
  const old = Object.values(phrases);
  phrases = dict(); phraseIndex = Fuzzy.makeIndex();
  old.sort((a, b) => b.count - a.count);
  for (const e of old) {
    const variants = e.variants || { [e.text]: e.count };
    let key = phraseIndex.find(e.text);
    if (!key) { key = Fuzzy.norm(e.text); if (!key) continue; phrases[key] = { text: e.text, count: 0, last: 0, variants: {} }; phraseIndex.add(e.text, key); }
    const t = phrases[key];
    t.count += e.count; t.last = Math.max(t.last, e.last || 0);
    for (const [v, c] of Object.entries(variants)) t.variants[v] = (t.variants[v] || 0) + c;
    t.text = Object.entries(t.variants).sort((a, b) => b[1] - a[1])[0][0];
  }
}
rebuildPhrases();
const CODE_RE = /^r-[a-z0-9]{6}$/;
const MAX_POOL = 3000;     // so viele verschiedene Phrasen merkt sich der Server höchstens
const MAX_HISTORY = 300;   // so viele Phrasen merkt sich ein Raum aus früheren Runden
let saveTimer;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.writeFile(DATA_FILE + '.tmp', JSON.stringify({ rooms, phrases }), err => {
      if (!err) fs.rename(DATA_FILE + '.tmp', DATA_FILE, () => {});
    });
  }, 1000);
}
setInterval(() => {
  const now = Date.now();
  for (const c of Object.keys(rooms)) if (now - rooms[c].touched > ROOM_TTL) delete rooms[c];
  save();
}, 3600 * 1000);

// ---------- Hilfen ----------
const ALPHA = 'abcdefghjkmnpqrstuvwxyz23456789';
const rid = n => { let s = ''; for (const b of crypto.randomBytes(n)) s += ALPHA[b % ALPHA.length]; return s; };
const randInt = n => crypto.randomInt(n);
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = randInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const str = (v, max) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');
const total = r => r.size * r.size;

function poolEntry(text) { const k = phraseIndex.find(text); return k ? phrases[k] : null; }
function remember(r, words) {
  const now = Date.now();
  for (const w of words) {
    let key = phraseIndex.find(w);
    if (!key) { key = Fuzzy.norm(w); if (!key) continue; phrases[key] = { text: w, count: 0, last: 0, variants: {} }; phraseIndex.add(w, key); }
    const e = phrases[key];
    e.count++; e.last = now; e.variants[w] = (e.variants[w] || 0) + 1;
    // angezeigt wird die am häufigsten benutzte Schreibweise
    e.text = Object.entries(e.variants).sort((a, b) => b[1] - a[1])[0][0];
  }
  const keys = Object.keys(phrases);
  if (keys.length > MAX_POOL) {
    // die am seltensten und am längsten nicht genutzten zuerst vergessen
    keys.sort((a, b) => (phrases[a].count - phrases[b].count) || (phrases[a].last - phrases[b].last));
    for (const k of keys.slice(0, keys.length - MAX_POOL)) delete phrases[k];
    rebuildPhrases();
  }
  const h = r.history || [];
  for (const w of words) if (Fuzzy.indexOf(h, w) < 0) h.push(w);
  r.history = h.slice(-MAX_HISTORY);
}
// Phrasen unscharf gruppieren und zählen: gespielte Karten + fertige Karten der laufenden Runde
function groupPhrases(r, selfPid) {
  const idx = Fuzzy.makeIndex(), groups = [];
  const add = (w, room, inCurrent) => {
    let g = idx.find(w);
    if (!g) {
      const e = poolEntry(w);
      g = { text: e ? e.text : w, room, n: e ? e.count : 0, pool: e };
      groups.push(g); idx.add(w, g);
      if (e) idx.add(e.text, g);
    }
    if (room) g.room = true;
    if (inCurrent) g.n++;
  };
  for (const w of currentRound(r, selfPid)) add(w, true, true);
  for (const w of (r.history || []).slice().reverse()) add(w, true, false);
  const popular = Object.values(phrases).sort((a, b) => (b.count - a.count) || (b.last - a.last)).slice(0, 400);
  for (const e of popular) add(e.text, false, false);
  return groups;
}
// Zufällige Auswahl ohne Wiederholung; häufig gespielte Phrasen kommen öfter dran
function pickWeighted(items, n) {
  items = items.slice(); const out = [];
  while (out.length < n && items.length) {
    const sum = items.reduce((a, x) => a + x.w, 0);
    let t = Math.random() * sum, i = 0;
    while (i < items.length - 1 && (t -= items[i].w) > 0) i++;
    out.push(items[i].text); items.splice(i, 1);
  }
  return out;
}
// Phrasen, die andere Mitspieler in der laufenden Runde schon auf ihre fertige Karte geschrieben haben
function currentRound(r, selfPid) {
  if (r.status !== 'collect') return [];
  const out = [];
  for (const [id, p] of Object.entries(r.players)) if (id !== selfPid && isReady(r, p)) out.push(...p.words);
  return out;
}
function suggest(r, exclude, n, selfPid) {
  const ex = Fuzzy.makeIndex();
  for (const w of exclude) ex.add(w, true);
  const out = [];
  const take = list => { for (const w of list) { if (out.length >= n) break; if (!ex.find(w)) { ex.add(w, true); out.push(w); } } };
  // 1. Phrasen aus der laufenden Runde und aus früheren Runden dieses Raums
  take(shuffle(currentRound(r, selfPid)));
  take(shuffle(r.history || []));
  // 2. Phrasen aus anderen Spielen auf diesem Server, gewichtet nach Beliebtheit
  if (out.length < n) {
    const pool = Object.values(phrases).filter(e => !ex.find(e.text)).map(e => ({ text: e.text, w: Math.sqrt(e.count) }));
    take(pickWeighted(pool, n - out.length));
  }
  return out;
}
const isReady = (r, p) => p.ready && p.round === r.round && Array.isArray(p.words) && p.words.length === total(r);

// ---------- Statische Dateien ----------
const server = http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400); return res.end(); }
  if (p === '/healthz') { res.writeHead(200); return res.end('ok'); }
  if (p === '/') p = '/index.html';
  const file = path.normalize(path.join(PUB, p));
  if (!file.startsWith(PUB + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Nicht gefunden'); }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(buf);
  });
});

// ---------- Live-Verbindung ----------
const wss = new WebSocketServer({ server, maxPayload: 16 * 1024 });
const sockets = new Map(); // code -> Set<ws>

function attach(ws, code, pid) {
  detach(ws);
  ws.code = code; ws.pid = pid || null;
  if (!sockets.has(code)) sockets.set(code, new Set());
  sockets.get(code).add(ws);
}
function detach(ws) {
  if (ws.code && sockets.has(ws.code)) {
    sockets.get(ws.code).delete(ws);
    if (!sockets.get(ws.code).size) sockets.delete(ws.code);
  }
  ws.code = null; ws.pid = null;
}
const send = (ws, o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); };
const err = (ws, msg) => send(ws, { t: 'error', msg });

function view(r, pid) {
  const me = pid && r.players[pid];
  const players = Object.entries(r.players)
    .sort((a, b) => a[1].joinedAt - b[1].joinedAt)
    .map(([id, p]) => ({
      id, name: p.name, ready: isReady(r, p), admin: id === r.admin,
      playing: !!r.cards[id], progress: r.cards[id] ? p.marks.length : 0,
    }));
  const card = me && r.cards[pid];
  return {
    t: 'state', code: r.code, title: r.title, size: r.size, status: r.status, round: r.round,
    me: me ? pid : null, isAdmin: !!me && r.admin === pid, players,
    myWords: me ? me.words : [], myReady: me ? isReady(r, me) : false,
    card: card ? { from: (r.players[card.from] || {}).name || 'Jemand', words: card.words } : null,
    marks: me ? me.marks : [],
    winner: r.winner ? { id: r.winner, name: (r.players[r.winner] || {}).name || 'Jemand' } : null,
  };
}
function broadcast(r) {
  r.touched = Date.now();
  save();
  for (const ws of sockets.get(r.code) || []) send(ws, view(r, ws.pid && r.players[ws.pid] ? ws.pid : null));
}

function handle(ws, m) {
  if ('code' in m && (typeof m.code !== 'string' || !CODE_RE.test(m.code))) return send(ws, { t: 'notfound' });
  const r = typeof m.code === 'string' ? rooms[m.code] : (ws.code ? rooms[ws.code] : undefined);
  const me = r && ws.code === r.code && ws.pid ? r.players[ws.pid] : null;

  switch (m.t) {
    case 'create': {
      const name = str(m.name, 30);
      if (!name) return err(ws, 'Bitte gib deinen Namen ein.');
      if (Object.keys(rooms).length >= MAX_ROOMS) return err(ws, 'Der Server ist gerade voll. Bitte später nochmal versuchen.');
      const size = [3, 4, 5].includes(m.size) ? m.size : 4;
      let code; do { code = 'r-' + rid(6); } while (rooms[code]);
      const pid = rid(12), token = rid(24);
      rooms[code] = {
        code, title: str(m.title, 60) || 'Bullshit-Bingo', size, admin: pid, status: 'collect', round: 1,
        players: dict({ [pid]: { name, token, words: [], ready: false, round: 1, marks: [], joinedAt: Date.now() } }),
        cards: dict(), winner: null, touched: Date.now(),
      };
      attach(ws, code, pid);
      send(ws, { t: 'joined', code, pid, token });
      return broadcast(rooms[code]);
    }
    case 'watch': {
      if (!r) return send(ws, { t: 'notfound' });
      attach(ws, r.code, null);
      return send(ws, view(r, null));
    }
    case 'resume': {
      if (!r) return send(ws, { t: 'notfound' });
      const p = r.players[m.pid];
      if (p && typeof m.token === 'string' && p.token === m.token) { attach(ws, r.code, m.pid); return send(ws, view(r, m.pid)); }
      attach(ws, r.code, null);
      send(ws, { t: 'forget', code: r.code });
      return send(ws, view(r, null));
    }
    case 'join': {
      if (!r) return send(ws, { t: 'notfound' });
      const name = str(m.name, 30);
      if (!name) return err(ws, 'Bitte gib deinen Namen ein.');
      if (Object.keys(r.players).length >= MAX_PLAYERS) return err(ws, 'Der Raum ist voll.');
      const pid = rid(12), token = rid(24);
      r.players[pid] = { name, token, words: [], ready: false, round: r.round, marks: [], joinedAt: Date.now() };
      attach(ws, r.code, pid);
      send(ws, { t: 'joined', code: r.code, pid, token });
      return broadcast(r);
    }
    case 'leave': detach(ws); return;
  }

  // Ab hier: nur für Teilnehmer des aktuellen Raums
  if (!r || !me) return err(ws, 'Du bist nicht in diesem Raum.');
  const admin = r.admin === ws.pid;

  switch (m.t) {
    case 'phraselist': {
      // Alle bekannten Phrasen zur Auswahl: erst dieser Raum (auch laufende Runde), dann die beliebtesten.
      // Ähnliche Schreibweisen sind zusammengefasst und zusammen gezählt.
      const items = groupPhrases(r, ws.pid).map(g => ({ text: g.text, room: !!g.room, n: g.n }));
      return send(ws, { t: 'phraselist', items });
    }
    case 'suggest': {
      const n = Math.min(Math.max(parseInt(m.n, 10) || 0, 0), 25);
      const exclude = Array.isArray(m.exclude) ? m.exclude.slice(0, 25).map(w => str(w, MAX_PHRASE)) : [];
      return send(ws, { t: 'suggestions', list: suggest(r, exclude, n, ws.pid) });
    }
    case 'card': {
      if (r.status !== 'collect') return err(ws, 'Die Karten sind schon verteilt.');
      if (!Array.isArray(m.words) || m.words.length !== total(r)) return err(ws, 'Bitte alle Felder ausfüllen.');
      const words = m.words.map(w => str(w, MAX_PHRASE));
      if (words.some(w => !w)) return err(ws, 'Bitte alle Felder ausfüllen.');
      const dup = Fuzzy.firstDuplicate(words);
      if (dup) return err(ws, `„${words[dup[0]]}“ und „${words[dup[1]]}“ sind fast gleich. Jede Floskel nur einmal, bitte.`);
      Object.assign(me, { words, ready: true, round: r.round });
      return broadcast(r);
    }
    case 'unready': {
      if (r.status !== 'collect') return;
      me.ready = false;
      return broadcast(r);
    }
    case 'kick': {
      if (!admin || r.status !== 'collect' || m.pid === r.admin || !r.players[m.pid]) return;
      delete r.players[m.pid];
      for (const s of sockets.get(r.code) || []) if (s.pid === m.pid) s.pid = null;
      return broadcast(r);
    }
    case 'distribute': {
      if (!admin || r.status !== 'collect') return;
      const ids = Object.keys(r.players);
      if (ids.length < 2) return err(ws, 'Mindestens 2 Mitspieler nötig.');
      if (!ids.every(id => isReady(r, r.players[id]))) return err(ws, 'Noch nicht alle sind fertig.');
      // Zufällige Reihenfolge, jeder bekommt die Karte des Nächsten -> niemand hat seine eigene
      const order = shuffle(ids);
      r.cards = dict();
      order.forEach((id, i) => {
        const from = order[(i + 1) % order.length];
        r.cards[id] = { from, words: shuffle(r.players[from].words) };
        r.players[id].marks = [];
      });
      // Sicherheitsnetz: niemand darf seine eigene Karte haben
      if (order.some(id => r.cards[id].from === id)) { r.cards = dict(); return err(ws, 'Verteilen fehlgeschlagen, bitte nochmal versuchen.'); }
      r.status = 'play'; r.winner = null;
      for (const id of order) remember(r, r.players[id].words);
      return broadcast(r);
    }
    case 'mark': {
      if (r.status !== 'play' || r.winner || !r.cards[ws.pid]) return;
      const i = m.i;
      if (!Number.isInteger(i) || i < 0 || i >= total(r)) return;
      const k = me.marks.indexOf(i);
      if (k >= 0) me.marks.splice(k, 1); else me.marks.push(i);
      if (me.marks.length === total(r)) r.winner = ws.pid;
      return broadcast(r);
    }
    case 'newround': {
      if (!admin || r.status !== 'play') return;
      r.status = 'collect'; r.round += 1; r.cards = dict(); r.winner = null;
      for (const p of Object.values(r.players)) { p.ready = false; p.marks = []; }
      return broadcast(r);
    }
  }
}

wss.on('connection', ws => {
  ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });
  let count = 0, windowStart = Date.now();
  ws.on('message', data => {
    const now = Date.now();
    if (now - windowStart > 10000) { windowStart = now; count = 0; }
    if (++count > 100) return; // einfache Bremse gegen Spam
    let m; try { m = JSON.parse(data); } catch { return; }
    if (!m || typeof m !== 'object' || Array.isArray(m)) return;
    try { handle(ws, m); } catch (e) { console.error('Fehler bei Nachricht', m.t, e); }
  });
  ws.on('close', () => detach(ws));
});
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false; ws.ping();
  }
}, 30000);

server.listen(PORT, () => console.log(`Bullshit-Bingo läuft auf http://localhost:${PORT}`));
