// Server HTTP (file statici del client + /healthz) e WebSocket su /ws, sulla stessa porta.

import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { WebSocketServer } from 'ws';
import { Hub } from './hub.js';
import { CardHub } from './cardhub.js';
import { FileStore } from './store.js';
import { StatsStore } from './stats.js';
import { parseMessage } from './protocol.js';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
};

export const MAX_MESSAGE_BYTES = 4096;
export const HEARTBEAT_MS = 30_000;

function clientIp(req, trustProxy) {
  if (trustProxy) {
    const cf = req.headers['cf-connecting-ip'];
    if (typeof cf === 'string' && cf) return cf;
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff) return xff.split(',')[0].trim();
  }
  return req.socket.remoteAddress ?? '';
}

async function serveStatic(publicDir, req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD', ...SECURITY_HEADERS }).end();
    return;
  }
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch {
    res.writeHead(400, SECURITY_HEADERS).end();
    return;
  }
  if (pathname.includes('\0')) {
    res.writeHead(400, SECURITY_HEADERS).end();
    return;
  }
  const root = normalize(publicDir.endsWith(sep) ? publicDir : publicDir + sep);
  let file = normalize(join(root, pathname));
  if (!file.startsWith(root)) {
    res.writeHead(403, SECURITY_HEADERS).end();
    return;
  }
  try {
    let info = await stat(file);
    if (info.isDirectory()) {
      file = join(file, 'index.html');
      info = await stat(file);
    }
    const type = MIME[extname(file).toLowerCase()] ?? 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': info.size,
      // HTML sempre aggiornato; il resto può stare in cache poco.
      'Cache-Control': type.startsWith('text/html') ? 'no-cache' : 'public, max-age=300',
      ...SECURITY_HEADERS,
    });
    if (req.method === 'HEAD') res.end();
    else createReadStream(file).pipe(res);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS }).end('Non trovato');
  }
}

/** POST /entra { code, password } → { game }: a quale pagina mandare chi entra da Haraki. */
function locate(cards, ip, req, res) {
  let body = '';
  const reply = (status, data) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...SECURITY_HEADERS });
    res.end(JSON.stringify(data));
  };
  req.on('data', (chunk) => {
    body += chunk;
    if (body.length > MAX_MESSAGE_BYTES) req.destroy();
  });
  req.on('end', () => {
    try {
      const { code, password } = parseMessage(body.replace(/^\{/, '{"type":"entra",'));
      reply(200, { game: cards.locate(ip, code, password) });
    } catch (err) {
      if (!err.code) console.error('errore interno', err);
      reply(400, { code: err.code ?? 'internal_error', message: err.message });
    }
  });
}

/**
 * Crea (senza avviarlo) il server. Restituisce { server, hub, wss, close }.
 * @param {ReturnType<import('./config.js').loadConfig>} config
 */
export function createAppServer(config, hubOptions = {}, cardOptions = {}) {
  const hub = new Hub({
    maxRooms: config.maxRooms,
    roomIdleMs: config.roomIdleMs,
    createPassword: config.createPassword,
    debug: config.debug,
    store: config.dataDir ? new FileStore(config.dataDir) : null,
    stats: new StatsStore(config.dataDir),
    ...hubOptions,
  });
  const cards = new CardHub({
    maxRooms: config.maxRooms,
    roomIdleMs: config.roomIdleMs,
    createPassword: config.createPassword,
    store: config.dataDir ? new FileStore(config.dataDir, 'giochi.json') : null,
    parliament: hub,
    ...cardOptions,
  });
  hub.codeTaken = (code) => cards.rooms.has(code);

  const server = createServer((req, res) => {
    if (req.url === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ok: true, rooms: hub.rooms.size }));
      return;
    }
    if (req.url === '/config.json') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ debug: config.debug, createPasswordRequired: Boolean(config.createPassword) }));
      return;
    }
    if (req.url === '/entra' && req.method === 'POST') {
      locate(cards, clientIp(req, config.trustProxy), req, res);
      return;
    }
    serveStatic(config.publicDir, req, res);
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
  const hubs = { '/ws': hub, '/ws-giochi': cards };

  server.on('upgrade', (req, socket, head) => {
    const path = new URL(req.url, 'http://x').pathname;
    const origin = req.headers.origin;
    const originOk = config.allowedOrigins.length === 0 || (origin && config.allowedOrigins.includes(origin));
    const target = Object.hasOwn(hubs, path) ? hubs[path] : null;
    if (!target || !originOk) {
      socket.write(`HTTP/1.1 ${!target ? '404 Not Found' : '403 Forbidden'}\r\nConnection: close\r\n\r\n`);
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req, target));
  });

  wss.on('connection', (ws, req, target) => {
    const conn = {
      ip: clientIp(req, config.trustProxy),
      session: null,
      send(obj) {
        if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(obj));
      },
      close(code, reason) {
        ws.close(code, reason);
      },
    };
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });
    ws.on('message', (data, isBinary) => {
      ws.isAlive = true;
      if (isBinary) return conn.send({ type: 'error', code: 'bad_message', message: 'messaggio non valido' });
      let msg;
      try {
        msg = parseMessage(data);
      } catch (err) {
        return conn.send({ type: 'error', code: err.code ?? 'bad_message', message: err.message });
      }
      target.handle(conn, msg);
    });
    ws.on('close', () => target.disconnect(conn));
    ws.on('error', () => {});
  });

  // Heartbeat: chiude le connessioni morte (telefono bloccato, rete persa),
  // così gli altri vedono il giocatore offline. Il posto resta.
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, HEARTBEAT_MS);
  const sweeper = setInterval(() => {
    hub.sweep();
    cards.sweep();
  }, 60_000);
  const ticker = setInterval(() => hub.tick(), 5_000);
  ticker.unref();
  heartbeat.unref();
  sweeper.unref();

  async function close() {
    clearInterval(heartbeat);
    clearInterval(sweeper);
    clearInterval(ticker);
    for (const ws of wss.clients) ws.terminate();
    wss.close();
    hub.flush();
    cards.flush();
    await new Promise((resolve) => server.close(resolve));
  }

  return { server, hub, cards, wss, close };
}
