// FPS OPPS — serveur : fichiers statiques + WebSocket (salons de 2 joueurs)
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createGameCore } from './shared/game-core.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(ROOT, 'public');
const SHARED = join(ROOT, 'shared');
const PORT = Number(process.env.PORT) || 3000;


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

// ---------- WebSocket : toute la logique est dans shared/game-core.js ----------
const core = createGameCore();
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  ws.on('message', (raw) => core.onMessage(ws, raw.toString()));
  ws.on('close', () => core.onClose(ws));
});

server.listen(PORT, () => {
  console.log(`FPS OPPS prêt sur http://localhost:${PORT}`);
});
