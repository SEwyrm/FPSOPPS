// FPS OPPS — Cloudflare Worker + Durable Object (ArenaRoom) : même logique que server.js
import { createGameCore } from './shared/game-core.js';

export class ArenaRoom {
  constructor(state, env) {
    this.core = createGameCore();
  }

  fetch(req) {
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('WebSocket attendu', { status: 426 });
    const { 0: client, 1: server } = new WebSocketPair();
    server.accept();
    server.addEventListener('message', (e) => this.core.onMessage(server, String(e.data)));
    server.addEventListener('close', () => this.core.onClose(server));
    server.addEventListener('error', () => this.core.onClose(server));
    return new Response(null, { status: 101, webSocket: client });
  }
}

export default {
  async fetch(req, env) {
    const { pathname } = new URL(req.url);
    if (pathname === '/healthz') return new Response('ok');
    if (pathname === '/ws') return env.ROOMS.get(env.ROOMS.idFromName('main')).fetch(req);
    return new Response('Introuvable', { status: 404 });
  },
};
