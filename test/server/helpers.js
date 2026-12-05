import { Hub } from '../../src/server/hub.js';

/** Connessione finta: raccoglie i messaggi inviati dal server. */
export function fakeConn(ip = '1.2.3.4') {
  const conn = {
    ip,
    session: null,
    sent: [],
    closed: null,
    send(obj) {
      this.sent.push(structuredClone(obj));
    },
    close(code, reason) {
      this.closed = { code, reason };
    },
    last(type) {
      for (let i = this.sent.length - 1; i >= 0; i--) if (!type || this.sent[i].type === type) return this.sent[i];
      return undefined;
    },
    clear() {
      this.sent = [];
    },
  };
  return conn;
}

export function makeHub(opts = {}) {
  let t = 1_000_000;
  const hub = new Hub({ seed: () => 42, now: () => t, ...opts });
  hub.advance = (ms) => (t += ms);
  return hub;
}

/** Crea una stanza con `n` giocatori connessi; il primo è l'host. */
export function roomWith(hub, n, password = 'segreta') {
  const host = fakeConn();
  hub.handle(host, { type: 'createRoom', name: 'Giocatore 1', password });
  const code = host.last('joined').code;
  const conns = [host];
  for (let i = 2; i <= n; i++) {
    const c = fakeConn();
    hub.handle(c, { type: 'joinRoom', code, password, name: `Giocatore ${i}` });
    conns.push(c);
  }
  return { code, conns, host, room: hub.rooms.get(code) };
}

/** Porta la stanza in partita: tutti pronti, ruoli distribuiti, tutti confermano, l'host inizia. */
export function startPlaying(hub, host, conns = [host]) {
  for (const c of conns) hub.handle(c, { type: 'setReady', ready: true });
  hub.handle(host, { type: 'startGame' });
  for (const c of conns) hub.handle(c, { type: 'confirmRole' });
  hub.handle(host, { type: 'beginGame' });
}
