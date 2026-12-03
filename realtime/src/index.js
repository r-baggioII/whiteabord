/* WhiteBoard: canal en vivo en Cloudflare (Worker + Durable Object).
 *
 * Reemplaza a Supabase Realtime para los cursores y los cambios en vivo.
 * Hay un Durable Object por tablero: recibe cada mensaje de un navegador y lo
 * reenvía a los demás. No guarda nada: los tableros siguen en Supabase.
 *
 * Protocolo (texto JSON por WebSocket, en wss://<worker>/board/<id>):
 *   navegador → servidor  {t:'auth', token, me}   primer mensaje: sesión de Supabase
 *                         {t:'ops', p} | {t:'cursor', p}
 *                         'ping'                   latido (lo responde Cloudflare sin despertar al objeto)
 *   servidor → navegador  {t:'ready'} | {t:'presence', list} | {t:'ops', p} | {t:'cursor', p}
 *
 * Acceso: el servidor le pregunta a Supabase, con la sesión de la persona, si
 * puede leer el tablero. Las políticas de supabase/schema.sql deciden: solo el
 * dueño y las personas invitadas. */
import { DurableObject } from 'cloudflare:workers';

const BOARD_PATH = /^\/board\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const m = url.pathname.match(BOARD_PATH);
    if (!m) return new Response('WhiteBoard realtime', { status: url.pathname === '/' ? 200 : 404 });
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Se espera un WebSocket', { status: 426 });
    const board = m[1].toLowerCase();
    const stub = env.ROOMS.get(env.ROOMS.idFromName(board));
    return stub.fetch(request);
  },
};

// Lee el contenido de un JWT. No lo verifica: eso lo hace Supabase en checkAccess.
function jwtPayload(token) {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = new TextDecoder().decode(Uint8Array.from(atob(part), c => c.charCodeAt(0)));
    return JSON.parse(json);
  } catch (e) {
    return null;
  }
}

const clip = (s, n) => String(s || '').slice(0, n);

export class BoardRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    // Responde los latidos sin despertar al objeto (no suma tiempo de uso).
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch(request) {
    const board = new URL(request.url).pathname.match(BOARD_PATH)[1].toLowerCase();
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ board, authed: false });
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string') return;
    let msg;
    try { msg = JSON.parse(raw); } catch (e) { return; }
    const att = ws.deserializeAttachment() || {};

    if (!att.authed) {
      if (msg.t !== 'auth' || att.checking) return;
      ws.serializeAttachment({ ...att, checking: true });
      const who = await this.checkAccess(att.board, String(msg.token || ''));
      if (!who) {
        ws.close(4403, 'Sin acceso a este tablero');
        return;
      }
      const me = msg.me || {};
      // id y email salen de la sesión verificada; el nombre y el sid los elige el navegador.
      const info = { sid: clip(me.sid, 64), id: who.id, email: who.email, name: clip(me.name, 80) || who.email.split('@')[0] };
      ws.serializeAttachment({ board: att.board, authed: true, info });
      ws.send(JSON.stringify({ t: 'ready' }));
      this.broadcastPresence();
      return;
    }

    if (msg.t === 'ops' || msg.t === 'cursor') this.relay(ws, raw);
  }

  async webSocketClose(ws, code) {
    try { ws.close(code === 1005 ? 1000 : code, 'bye'); } catch (e) { /* ya cerrado */ }
    this.broadcastPresence(ws);
  }

  async webSocketError(ws) {
    this.broadcastPresence(ws);
  }

  authedSockets(except) {
    return this.ctx.getWebSockets().filter(s => s !== except && (s.deserializeAttachment() || {}).authed);
  }

  relay(from, raw) {
    for (const s of this.authedSockets(from)) {
      try { s.send(raw); } catch (e) { /* se cerró justo ahora */ }
    }
  }

  broadcastPresence(gone) {
    const sockets = this.authedSockets(gone);
    const msg = JSON.stringify({ t: 'presence', list: sockets.map(s => s.deserializeAttachment().info) });
    for (const s of sockets) {
      try { s.send(msg); } catch (e) { /* se cerró justo ahora */ }
    }
  }

  // ¿Esta sesión de Supabase puede leer el tablero? Si el token no es válido o
  // la persona no tiene acceso, Supabase no devuelve la fila.
  async checkAccess(board, token) {
    const claims = jwtPayload(token);
    if (!claims || !claims.sub) return null;
    try {
      const res = await fetch(`${this.env.SUPABASE_URL}/rest/v1/boards?id=eq.${board}&select=id`, {
        headers: { apikey: this.env.SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return null;
      const rows = await res.json();
      if (!Array.isArray(rows) || !rows.length) return null;
    } catch (e) {
      return null;
    }
    return { id: claims.sub, email: String(claims.email || '').toLowerCase() };
  }
}
