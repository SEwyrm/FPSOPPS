// FPS OPPS — serveur : fichiers statiques + WebSocket (salons de 2 joueurs)
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { MAPS, WEAPONS, GULAG } from './shared/maps.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(ROOT, 'public');
const SHARED = join(ROOT, 'shared');
const PORT = Number(process.env.PORT) || 3000;

const ROUND_MS = 180_000;        // 3 minutes par manche
const BETWEEN_MS = 7_000;        // pause entre deux manches
const GULAG_MS = 45_000;         // durée maximale d'un duel goulag
const PICKUP_RESPAWN_MS = 40_000;
const PICKUP_RANGE2 = 9;         // 3 m (au carré)
const MAX_PLAYERS = 2;
const ROUNDS = MAPS.length;      // une map par manche
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

// ---------- HTTP (fichiers statiques) ----------
const server = http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  if (pathname === '/healthz') { res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok'); return; }
  let file;
  if (pathname === '/') file = join(PUBLIC, 'index.html');
  else if (pathname.startsWith('/shared/')) file = join(SHARED, pathname.slice('/shared/'.length));
  else file = join(PUBLIC, pathname);
  file = normalize(file);
  if (!file.startsWith(PUBLIC + '/') && !file.startsWith(SHARED + '/')) {
    res.writeHead(403).end();
    return;
  }
  try {
    const data = await readFile(file);
    res.writeHead(200, {
      'Content-Type': MIME[extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  } catch {
    res.writeHead(404).end('Introuvable');
  }
});

// ---------- Utilitaires ----------
const rooms = new Map();
let nextPlayerId = 1;

const send = (ws, msg) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg)); };

function everyone(room, msg, exceptId = null) {
  for (const p of room.players.values()) if (p.id !== exceptId) send(p.ws, msg);
}

function schedule(room, fn, ms) {
  const t = setTimeout(() => { room.timers.delete(t); fn(); }, ms);
  room.timers.add(t);
  return t;
}
function cancel(room, t) { clearTimeout(t); room.timers.delete(t); }
function clearAll(room) {
  for (const t of room.timers) clearTimeout(t);
  room.timers.clear();
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function makeCode() {
  let code;
  do {
    code = Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
  } while (rooms.has(code));
  return code;
}

function createRoom() {
  const code = makeCode();
  const room = {
    code,
    players: new Map(),
    phase: 'lobby',        // lobby | round | between | end
    round: 0,
    mapIdx: 0,
    weapons: new Map(),    // id arme -> disponible ?
    gulag: null,           // { a, b, timer }
    timers: new Set(),
  };
  rooms.set(code, room);
  return room;
}

function sanitizeName(n) {
  return String(n ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16) || 'Joueur';
}

function playerList(room) {
  return [...room.players.values()].map((p) => ({
    id: p.id, name: p.name, ready: p.ready, kills: p.kills, gulagWins: p.gulagWins,
  }));
}

function broadcastLobby(room) {
  everyone(room, { type: 'lobby', phase: room.phase, players: playerList(room) });
}

// ---------- Salon ----------
function handleJoin(ws, msg) {
  if (ws.playerId) return;
  let room;
  if (!msg.room) {
    room = createRoom();
  } else {
    room = rooms.get(String(msg.room).trim().toUpperCase());
    if (!room) return send(ws, { type: 'error', msg: 'Salon introuvable. Vérifie le code ou le lien.' });
    if (room.players.size >= MAX_PLAYERS) return send(ws, { type: 'error', msg: 'Salon plein (2 joueurs max).' });
    if (room.phase !== 'lobby') return send(ws, { type: 'error', msg: 'Une partie est déjà en cours dans ce salon.' });
  }
  const p = {
    id: String(nextPlayerId++), ws, name: sanitizeName(msg.name),
    ready: false, kills: 0, gulagWins: 0,
    hp: 100, alive: true, inGulag: false, pos: [0, 0, 0], yaw: 0, pitch: 0,
  };
  room.players.set(p.id, p);
  ws.playerId = p.id;
  ws.roomCode = room.code;
  send(ws, { type: 'joined', room: room.code, id: p.id });
  broadcastLobby(room);
}

function leave(ws) {
  const room = rooms.get(ws.roomCode);
  if (!room || !ws.playerId) return;
  const p = room.players.get(ws.playerId);
  if (!p) return;
  room.players.delete(p.id);
  if (room.players.size === 0) {
    clearAll(room);
    rooms.delete(room.code);
    return;
  }
  if (room.phase === 'round' || room.phase === 'between') {
    clearAll(room);
    room.gulag = null;
    room.phase = 'lobby';
    for (const q of room.players.values()) { q.ready = false; q.inGulag = false; }
    everyone(room, { type: 'abandon', name: p.name });
  }
  broadcastLobby(room);
}

function handleReady(room, p) {
  if (room.phase !== 'lobby') return;
  p.ready = !p.ready;
  broadcastLobby(room);
  const all = [...room.players.values()];
  if (all.length === MAX_PLAYERS && all.every((q) => q.ready)) startMatch(room);
}

// ---------- Partie : manches ----------
function startMatch(room) {
  for (const p of room.players.values()) { p.kills = 0; p.gulagWins = 0; }
  room.round = 0;
  startRound(room);
}

function startRound(room) {
  room.round++;
  room.mapIdx = room.round - 1;
  room.phase = 'round';
  room.gulag = null;
  const map = MAPS[room.mapIdx];
  room.weapons = new Map(map.weapons.map((w) => [w.id, true]));

  const picks = shuffle(map.spawns.map((_, i) => i));
  const spawns = {};
  [...room.players.values()].forEach((p, i) => {
    p.ready = false;
    p.alive = true;
    p.inGulag = false;
    p.hp = 100;
    p.pos = [...map.spawns[picks[i]]];
    spawns[p.id] = [...p.pos];
  });

  everyone(room, {
    type: 'round',
    round: room.round,
    rounds: ROUNDS,
    mapIdx: room.mapIdx,
    remainingMs: ROUND_MS,
    spawns,
    weapons: Object.fromEntries(room.weapons),
  });
  schedule(room, () => endRound(room), ROUND_MS);
}

function endRound(room) {
  if (room.phase !== 'round') return;
  clearAll(room);
  room.gulag = null;
  room.phase = 'between';
  for (const p of room.players.values()) p.inGulag = false;
  everyone(room, { type: 'roundEnd', round: room.round, rounds: ROUNDS, scores: playerList(room) });
  if (room.round >= ROUNDS) schedule(room, () => endMatch(room), BETWEEN_MS);
  else schedule(room, () => startRound(room), BETWEEN_MS);
}

function endMatch(room) {
  if (room.phase !== 'between') return;
  const scores = playerList(room);
  const top = Math.max(...scores.map((s) => s.kills));
  const leaders = scores.filter((s) => s.kills === top);
  const winner = leaders.length === 1 ? leaders[0].name : null;
  room.phase = 'end';
  everyone(room, { type: 'matchEnd', scores, winner });
  room.phase = 'lobby';
  for (const p of room.players.values()) p.ready = false;
  broadcastLobby(room);
}

// ---------- Combat ----------
function handleHit(room, shooter, msg) {
  if (room.phase !== 'round' || !shooter.alive) return;
  const target = room.players.get(String(msg.target));
  if (!target || target === shooter || !target.alive) return;
  if (shooter.inGulag !== target.inGulag) return;
  if (shooter.inGulag && !room.gulag) return;
  const w = WEAPONS[msg.weapon];
  if (!w) return;
  const hits = Math.min(w.pellets, Math.max(0, Math.floor(Number(msg.hits) || 0)));
  if (!hits) return;

  target.hp = Math.max(0, target.hp - w.dmg * hits);
  everyone(room, { type: 'hp', id: target.id, hp: target.hp });
  if (target.hp > 0) return;

  if (target.inGulag) {            // duel goulag gagné
    endGulag(room, shooter.id);
    return;
  }
  // élimination sur la carte -> goulag
  target.alive = false;
  shooter.kills++;
  everyone(room, {
    type: 'kill', killer: shooter.id, victim: target.id,
    killerName: shooter.name, victimName: target.name,
  });
  startGulag(room, shooter, target);
}

function startGulag(room, killer, victim) {
  room.gulag = { a: killer.id, b: victim.id, timer: null };
  const spawns = {};
  [killer, victim].forEach((p, i) => {
    p.inGulag = true;
    p.alive = true;
    p.hp = 100;
    spawns[p.id] = [...GULAG.spawns[i]];
  });
  everyone(room, { type: 'gulagStart', a: killer.id, b: victim.id, spawns });
  room.gulag.timer = schedule(room, () => endGulag(room, null), GULAG_MS);
}

function endGulag(room, winnerId) {
  const g = room.gulag;
  if (!g) return;
  cancel(room, g.timer);
  room.gulag = null;
  const map = MAPS[room.mapIdx];
  const picks = shuffle(map.spawns.map((_, i) => i));
  const spawns = {};
  [g.a, g.b].forEach((id, i) => {
    const p = room.players.get(id);
    if (!p) return;
    p.inGulag = false;
    p.alive = true;
    p.hp = 100;
    p.pos = [...map.spawns[picks[i]]];
    spawns[id] = [...p.pos];
  });
  if (winnerId) room.players.get(winnerId).gulagWins++;
  everyone(room, { type: 'gulagEnd', winner: winnerId, spawns });
}

// ---------- Armes cachées ----------
function handlePickup(room, p, msg) {
  if (room.phase !== 'round' || !p.alive || p.inGulag) return;
  const spot = MAPS[room.mapIdx].weapons.find((w) => w.id === msg.id);
  if (!spot || room.weapons.get(spot.id) !== true) return;
  const dx = p.pos[0] - spot.pos[0];
  const dz = p.pos[2] - spot.pos[2];
  if (dx * dx + dz * dz > PICKUP_RANGE2) return;

  room.weapons.set(spot.id, false);
  everyone(room, { type: 'weapon', id: spot.id, available: false });
  send(p.ws, { type: 'pickupOk', id: spot.id, weapon: spot.weapon });
  schedule(room, () => {
    if (room.phase === 'round' && room.weapons.has(spot.id)) {
      room.weapons.set(spot.id, true);
      everyone(room, { type: 'weapon', id: spot.id, available: true });
    }
  }, PICKUP_RESPAWN_MS);
}

// ---------- Messages ----------
function handleMove(room, p, msg) {
  const v = msg.p;
  if (!Array.isArray(v) || v.length !== 3 || !v.every(Number.isFinite)) return;
  p.pos = v;
  p.yaw = Number(msg.yaw) || 0;
  p.pitch = Number(msg.pitch) || 0;
  everyone(room, { type: 'pos', id: p.id, p: v, yaw: p.yaw, pitch: p.pitch }, p.id);
}

function handleChat(room, p, msg) {
  const text = String(msg.text ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 200);
  if (!text) return;
  everyone(room, { type: 'chat', name: p.name, text });
}

// ---------- WebSocket ----------
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    if (msg.type === 'join') return handleJoin(ws, msg);
    const room = rooms.get(ws.roomCode);
    const p = room && room.players.get(ws.playerId);
    if (!p) return;
    switch (msg.type) {
      case 'ready': return handleReady(room, p);
      case 'move': return handleMove(room, p, msg);
      case 'hit': return handleHit(room, p, msg);
      case 'pickup': return handlePickup(room, p, msg);
      case 'chat': return handleChat(room, p, msg);
    }
  });
  ws.on('close', () => leave(ws));
});

server.listen(PORT, () => {
  console.log(`FPS OPPS prêt sur http://localhost:${PORT}`);
});
