// FPS OPPS — serveur : fichiers statiques + WebSocket (salons de 2 joueurs)
import http from 'node:http';
import { randomBytes } from 'node:crypto';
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
const RECONNECT_MS = 60_000;     // délai pour revenir dans la partie après une coupure
const PICKUP_RANGE2 = 9;         // 3 m (au carré)
const MAX_MOVE_SPEED = 10.5;    // vitesse maximale serveur (sprint inclus)
const MAX_COORD = 34;
const shotTimes = new Map();
const MAX_PLAYERS = 2;
const ROUNDS = 3;                // 3 manches, maps tirées au sort parmi toutes les maps
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.glb': 'model/gltf-binary',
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

const send = (ws, msg) => { if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg)); };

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
    mapOrder: [],          // maps tirées au sort pour la partie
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
    id: String(nextPlayerId++), ws, token: randomBytes(16).toString('hex'), graceTimer: null, name: sanitizeName(msg.name),
    ready: false, kills: 0, gulagWins: 0,
    hp: 100, alive: true, inGulag: false, pos: [0, 0, 0], yaw: 0, pitch: 0, lastMoveAt: Date.now(), lastShotAt: 0,
  };
  room.players.set(p.id, p);
  ws.playerId = p.id;
  ws.roomCode = room.code;
  send(ws, { type: 'joined', room: room.code, id: p.id, token: p.token });
  broadcastLobby(room);
}

// Coupure : le joueur garde sa place pendant RECONNECT_MS, la manche continue sans pause
function leave(ws) {
  const room = rooms.get(ws.roomCode);
  if (!room || !ws.playerId) return;
  const p = room.players.get(ws.playerId);
  if (!p || p.ws !== ws) return;
  p.ws = null;
  if (room.phase === 'lobby') return dropPlayer(room, p);
  everyone(room, { type: 'presence', id: p.id, online: false });
  p.graceTimer = setTimeout(() => dropPlayer(room, p), RECONNECT_MS);
}

function dropPlayer(room, p) {
  if (p.graceTimer) { clearTimeout(p.graceTimer); p.graceTimer = null; }
  if (p.ws || !room.players.has(p.id)) return;   // déjà revenu entre-temps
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

function handleRejoin(ws, msg) {
  if (ws.playerId) return;
  const room = rooms.get(String(msg.room || '').trim().toUpperCase());
  const p = room && [...room.players.values()].find((q) => q.token === msg.token);
  if (!p) return send(ws, { type: 'error', expired: true, msg: 'Ta session a expiré. Rejoins le salon avec le lien.' });
  if (p.graceTimer) { clearTimeout(p.graceTimer); p.graceTimer = null; }
  if (p.ws && p.ws !== ws) { try { p.ws.close(); } catch { /* ignore */ } }
  p.ws = ws;
  ws.playerId = p.id;
  ws.roomCode = room.code;
  send(ws, { type: 'joined', room: room.code, id: p.id, token: p.token, resumed: true });
  everyone(room, { type: 'presence', id: p.id, online: true }, p.id);
  broadcastLobby(room);
  if (room.phase === 'round') {
    const opp = [...room.players.values()].find((q) => q.id !== p.id);
    send(ws, {
      type: 'resume', round: room.round, rounds: ROUNDS, mapIdx: room.mapIdx,
      remainingMs: Math.max(0, room.endsAt - Date.now()), pos: p.pos, hp: p.hp, alive: p.alive,
      inGulag: p.inGulag, weapons: Object.fromEntries(room.weapons),
      kills: p.kills, oppKills: opp ? opp.kills : 0,
    });
  }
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
  room.mapOrder = shuffle(MAPS.map((_, i) => i)).slice(0, ROUNDS);
  startRound(room);
}

function startRound(room) {
  room.round++;
  room.mapIdx = room.mapOrder[room.round - 1];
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
  room.endsAt = Date.now() + ROUND_MS;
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
function rayBox(origin, dir, box) {
  let lo = 0, hi = Infinity;
  const mins = [box.p[0] - box.s[0] / 2, box.p[1] - box.s[1] / 2, box.p[2] - box.s[2] / 2];
  const maxs = [box.p[0] + box.s[0] / 2, box.p[1] + box.s[1] / 2, box.p[2] + box.s[2] / 2];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(dir[i]) < 1e-8) { if (origin[i] < mins[i] || origin[i] > maxs[i]) return Infinity; continue; }
    let a = (mins[i] - origin[i]) / dir[i], b = (maxs[i] - origin[i]) / dir[i];
    if (a > b) [a, b] = [b, a];
    lo = Math.max(lo, a); hi = Math.min(hi, b);
    if (lo > hi) return Infinity;
  }
  return lo;
}

// Tir visible par les adversaires : relayé avec l'origine recalculée par le serveur
function handleShot(room, p, msg) {
  if (room.phase !== 'round' || !p.alive) return;
  const w = WEAPONS[String(msg.weapon || '')];
  if (!w || !Array.isArray(msg.d) || msg.d.length !== 3) return;
  const d = msg.d.map(Number);
  const n = Math.hypot(...d);
  if (!(n > 0.5 && n < 1.5)) return;
  const now = Date.now();
  if (now - (p.lastRelay || 0) < w.rate * 1000 * 0.7) return;
  p.lastRelay = now;
  const len = Math.min(Math.max(Number(msg.len) || 0, 0), w.range);
  everyone(room, {
    type: 'shot', from: p.id, weapon: String(msg.weapon),
    o: [p.pos[0], p.pos[1] + 1.6, p.pos[2]], d: d.map((v) => v / n), len,
  }, p.id);
}

function handleHit(room, shooter, msg) {
  if (room.phase !== 'round' || !shooter.alive) return;
  const target = room.players.get(String(msg.target));
  if (!target || target === shooter || !target.alive) return;
  if (shooter.inGulag !== target.inGulag || (shooter.inGulag && !room.gulag)) return;
  const weaponName = String(msg.weapon || '');
  const w = WEAPONS[weaponName];
  if (!w) return;

  // Cadence contrôlée par le serveur : les rafales client ne peuvent pas accélérer l'arme.
  const now = Date.now();
  const last = shooter.lastShotAt || 0;
  if (now - last < w.rate * 1000 * 0.88) return;
  shooter.lastShotAt = now;

  // Le serveur recalcule la visée depuis la dernière orientation reçue.
  const yaw = shooter.yaw, pitch = shooter.pitch;
  const dir = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
  const origin = [shooter.pos[0], shooter.pos[1] + 1.6, shooter.pos[2]];
  const center = [target.pos[0], target.pos[1] + 0.9, target.pos[2]];
  const to = center.map((v, i) => v - origin[i]);
  const distance = Math.hypot(...to);
  if (distance > w.range || distance < 0.1) return;
  const along = to.reduce((sum, v, i) => sum + v * dir[i], 0);
  if (along <= 0) return;
  const perpendicular = Math.sqrt(Math.max(0, distance * distance - along * along));
  if (perpendicular > 0.85 + along * Math.tan(w.spread + 0.035)) return;

  // Contrôle de ligne de vue : un mur bloque le tir.
  const boxes = shooter.inGulag ? GULAG.boxes : MAPS[room.mapIdx].boxes;
  const obstruction = boxes.some((b) => {
    const t = rayBox(origin, dir, b);
    return t > 0.05 && t < along - 0.45;
  });
  if (obstruction) return;

  // Les dégâts sont calculés par le serveur, jamais depuis le nombre de touches client.
  target.hp = Math.max(0, target.hp - w.dmg);
  everyone(room, { type: 'hp', id: target.id, hp: target.hp });
  if (target.hp > 0) return;
  if (target.inGulag) { endGulag(room, shooter.id); return; }
  target.alive = false;
  shooter.kills++;
  everyone(room, { type: 'kill', killer: shooter.id, victim: target.id, killerName: shooter.name, victimName: target.name });
  startGulag(room, shooter, target);
}

function startGulag(room, killer, victim) {
  room.gulag = { a: killer.id, b: victim.id, timer: null };
  const spawns = {};
  [killer, victim].forEach((p, i) => {
    p.inGulag = true;
    p.alive = true;
    p.hp = 100;
    p.pos = [...GULAG.spawns[i]];
    p.lastMoveAt = Date.now();
    spawns[p.id] = [...p.pos];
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
    p.lastMoveAt = Date.now();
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
  if (room.phase !== 'round' || !p.alive) return;
  const v = msg.p;
  if (!Array.isArray(v) || v.length !== 3 || !v.every(Number.isFinite)) return;
  const now = Date.now();
  const dt = Math.min(0.25, Math.max(0.025, (now - (p.lastMoveAt || now)) / 1000));
  const dx = v[0] - p.pos[0], dy = v[1] - p.pos[1], dz = v[2] - p.pos[2];
  const horizontal = Math.hypot(dx, dz);
  // Limite la vitesse et les téléportations, avec une petite marge pour la latence réseau.
  if (horizontal > MAX_MOVE_SPEED * dt + 0.85 || Math.abs(dy) > 2.2 || v.some(n => Math.abs(n) > (p.inGulag ? 530 : MAX_COORD))) return;
  const boxes = p.inGulag ? GULAG.boxes : MAPS[room.mapIdx].boxes;
  const blocked = boxes.some(b => {
    const minx=b.p[0]-b.s[0]/2, maxx=b.p[0]+b.s[0]/2;
    const minz=b.p[2]-b.s[2]/2, maxz=b.p[2]+b.s[2]/2;
    const miny=b.p[1]-b.s[1]/2, maxy=b.p[1]+b.s[1]/2;
    return v[0]+0.35>minx && v[0]-0.35<maxx && v[2]+0.35>minz && v[2]-0.35<maxz && v[1]+1.75>miny && v[1]+0.5<maxy;
  });
  if (blocked) return;
  p.pos = v;
  p.yaw = Number.isFinite(msg.yaw) ? Math.atan2(Math.sin(msg.yaw), Math.cos(msg.yaw)) : p.yaw;
  p.pitch = Number.isFinite(msg.pitch) ? Math.max(-1.45, Math.min(1.45, msg.pitch)) : p.pitch;
  p.lastMoveAt = now;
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
    if (msg.type === 'rejoin') return handleRejoin(ws, msg);
    const room = rooms.get(ws.roomCode);
    const p = room && room.players.get(ws.playerId);
    if (!p) return;
    switch (msg.type) {
      case 'ready': return handleReady(room, p);
      case 'move': return handleMove(room, p, msg);
      case 'hit': return handleHit(room, p, msg);
      case 'shot': return handleShot(room, p, msg);
      case 'pickup': return handlePickup(room, p, msg);
      case 'chat': return handleChat(room, p, msg);
    }
  });
  ws.on('close', () => leave(ws));
});

server.listen(PORT, () => {
  console.log(`FPS OPPS prêt sur http://localhost:${PORT}`);
});
