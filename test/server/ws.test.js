// Prova end-to-end: server vero su una porta libera, client WebSocket veri.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import WebSocket from 'ws';
import { loadConfig } from '../../src/server/config.js';
import { createAppServer } from '../../src/server/server.js';

let app;
let base;

before(async () => {
  app = createAppServer({ ...loadConfig({}), port: 0, host: '127.0.0.1' });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  base = `127.0.0.1:${app.server.address().port}`;
});
after(() => app.close());

/** Client di prova: coda dei messaggi ricevuti e attesa del prossimo di un certo tipo. */
async function client() {
  const ws = new WebSocket(`ws://${base}/ws`);
  const queue = [];
  const waiters = [];
  ws.on('message', (d) => {
    const msg = JSON.parse(d);
    const i = waiters.findIndex((w) => w.type === msg.type);
    if (i >= 0) waiters.splice(i, 1)[0].resolve(msg);
    else queue.push(msg);
  });
  await new Promise((r, j) => ws.once('open', r).once('error', j));
  return {
    ws,
    send: (m) => ws.send(typeof m === 'string' ? m : JSON.stringify(m)),
    next(type) {
      const i = queue.findIndex((m) => m.type === type);
      if (i >= 0) return Promise.resolve(queue.splice(i, 1)[0]);
      return new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error(`timeout in attesa di ${type}`)), 3000);
        waiters.push({ type, resolve: (m) => (clearTimeout(t), resolve(m)) });
      });
    },
    async until(type, pred) {
      for (;;) {
        const m = await this.next(type);
        if (pred(m)) return m;
      }
    },
    drain() {
      queue.length = 0;
    },
    close: () => new Promise((r) => (ws.once('close', r), ws.close())),
  };
}

describe('server HTTP + WebSocket', () => {
  it('serve la pagina, /healthz e /config.json; blocca path traversal', async () => {
    const page = await fetch(`http://${base}/`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /text\/html/);
    assert.match(await page.text(), /Secret Parliament/);
    assert.deepEqual(await (await fetch(`http://${base}/healthz`)).json(), { ok: true, rooms: 0 });
    assert.deepEqual(await (await fetch(`http://${base}/config.json`)).json(), { debug: false, createPasswordRequired: false });
    assert.equal((await fetch(`http://${base}/client.js`)).status, 200);
    assert.equal((await fetch(`http://${base}/nonesiste.js`)).status, 404);
    const traversal = await fetch(`http://${base}/%2e%2e/package.json`);
    assert.ok([403, 404].includes(traversal.status));
    assert.equal((await fetch(`http://${base}/`, { method: 'POST' })).status, 405);
  });

  it('messaggi non JSON danno errore e la connessione resta aperta', async () => {
    const c = await client();
    c.send('non json');
    assert.equal((await c.next('error')).code, 'bad_json');
    c.send({ type: 'ping' });
    await c.next('pong');
    await c.close();
  });

  it('chiude i messaggi troppo grandi', async () => {
    const c = await client();
    const closed = new Promise((r) => c.ws.once('close', (code) => r(code)));
    c.send(JSON.stringify({ type: 'ping', pad: 'x'.repeat(10_000) }));
    assert.equal(await closed, 1009);
  });

  it('stanza, partita e riconnessione dopo che il telefono si blocca', async () => {
    const host = await client();
    host.send({ type: 'createRoom', name: 'Anna', password: 'segreta' });
    const { code } = await host.next('joined');
    const others = [];
    for (const name of ['Bruno', 'Carla', 'Dario', 'Elena']) {
      const c = await client();
      c.send({ type: 'joinRoom', code, password: 'segreta', name });
      c.joined = await c.next('joined');
      others.push(c);
    }
    for (const c of [host, ...others]) c.send({ type: 'setReady', ready: true });
    await host.until('state', (m) => m.room.players.every((p) => p.ready));
    host.send({ type: 'startGame' });
    for (const c of [host, ...others]) c.send({ type: 'confirmRole' });
    await host.until('state', (m) => m.room.players.every((p) => p.ack));
    host.send({ type: 'beginGame' });
    const st = await host.until('state', (m) => m.room.status === 'playing');
    assert.ok(st.game.you.role);

    // Elena perde la connessione (telefono bloccato)
    const elena = others[3];
    const { token, playerId } = elena.joined;
    const role = (await elena.until('state', (m) => m.game)).game.you.role;
    await elena.close();
    await host.until('state', (m) => !m.room.players.find((p) => p.id === playerId).connected);

    // e torna con il token salvato
    const back = await client();
    back.send({ type: 'resume', code, token });
    assert.equal((await back.next('joined')).playerId, playerId);
    const resumed = await back.until('state', (m) => m.game);
    assert.equal(resumed.game.you.role, role);
    assert.equal(resumed.room.players.find((p) => p.id === playerId).connected, true);

    // il Presidente nomina un Cancelliere: tutti ricevono la nuova fase
    const presId = resumed.game.presidentId;
    const conns = { [st.you.id]: host, [playerId]: back };
    for (const c of others.slice(0, 3)) conns[c.joined.playerId] = c;
    const target = resumed.game.players.find((p) => p.id !== presId).id;
    for (const c of Object.values(conns)) c.drain();
    conns[presId].send({ type: 'action', action: { type: 'nominate', targetId: target } });
    for (const c of Object.values(conns)) await c.until('state', (m) => m.game.phase === 'election');
    await Promise.all(Object.values(conns).map((c) => c.close()));
  });

  it('rifiuta WebSocket da origini non ammesse se ALLOWED_ORIGINS è impostato', async () => {
    const strict = createAppServer({ ...loadConfig({ ALLOWED_ORIGINS: 'https://gioco.example' }) });
    await new Promise((r) => strict.server.listen(0, '127.0.0.1', r));
    const url = `ws://127.0.0.1:${strict.server.address().port}/ws`;
    const bad = new WebSocket(url, { origin: 'https://altro.example' });
    await new Promise((r) => bad.once('error', r));
    const good = new WebSocket(url, { origin: 'https://gioco.example' });
    await new Promise((r, j) => good.once('open', r).once('error', j));
    good.close();
    await strict.close();
  });
});
