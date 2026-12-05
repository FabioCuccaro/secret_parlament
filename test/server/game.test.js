import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { STATUS } from '../../src/server/hub.js';
import { cleanAction } from '../../src/server/protocol.js';
import { fakeConn, makeHub, roomWith } from './helpers.js';

function idOf(c) {
  return c.last('joined').playerId;
}

/** Sceglie un'azione valida a partire dalla sola vista del giocatore (come farebbe un client). */
function pickAction(view, rnd) {
  const a = view.availableActions.find((x) => !(x.type === 'vote' && x.hasVoted));
  if (!a) return null;
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  if (a.targets) return { type: a.type, targetId: pick(a.targets) };
  if (a.cardIndexes) return { type: a.type, cardIndex: pick(a.cardIndexes) };
  if (a.type === 'vote') return { type: 'vote', vote: rnd() < 0.7 };
  if (a.type === 'vetoResponse') return { type: a.type, accept: rnd() < 0.5 };
  return { type: a.type };
}

function lcg(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

describe('partita via server', () => {
  it('ogni giocatore riceve solo ciò che può vedere', () => {
    const hub = makeHub();
    const { conns, host } = roomWith(hub, 7);
    hub.handle(host, { type: 'startGame' });
    const full = hub.rooms.get(host.last('joined').code).game;
    for (const c of conns) {
      const st = c.last('state');
      const raw = JSON.stringify(st);
      assert.equal(st.game.you.id, idOf(c));
      assert.ok(!('deck' in st.game) && !('rng' in st.game), 'niente mazzo né seme');
      const mine = full.players.find((p) => p.id === idOf(c));
      const visibleRoles = st.game.players.filter((p) => p.role).map((p) => p.id);
      if (mine.role === 'liberal' || mine.role === 'hitler') {
        // con 7 giocatori Hitler non conosce i Fascisti
        assert.deepEqual(visibleRoles, [mine.id]);
      } else {
        assert.equal(visibleRoles.length, 3, 'un fascista vede sé, l’altro fascista e Hitler');
      }
      assert.equal(raw.includes('token'), false, 'nessun token nello stato');
    }
  });

  it("l'id del giocatore lo decide il server e i campi extra vengono scartati", () => {
    assert.deepEqual(cleanAction({ type: 'vote', vote: true, playerId: 'altro', extra: 1 }, 'io'), {
      type: 'vote',
      vote: true,
      playerId: 'io',
    });
    assert.throws(() => cleanAction({ type: 'vote', vote: 'si' }, 'io'), { code: 'invalid_action' });
    assert.throws(() => cleanAction({ type: 'presidentDiscard', cardIndex: 5 }, 'io'), { code: 'invalid_action' });
    assert.throws(() => cleanAction({ type: 'constructor' }, 'io'), { code: 'invalid_action' });
    assert.throws(() => cleanAction({ type: 'nominate', targetId: { x: 1 } }, 'io'), { code: 'invalid_target' });
  });

  it('rifiuta azioni di chi non è di turno, con il codice del motore', () => {
    const hub = makeHub();
    const { conns, host } = roomWith(hub, 5);
    hub.handle(host, { type: 'startGame' });
    const presId = host.last('state').game.presidentId;
    const notPres = conns.find((c) => idOf(c) !== presId);
    const target = conns.find((c) => c !== notPres && idOf(c) !== presId);
    hub.handle(notPres, { type: 'action', action: { type: 'nominate', targetId: idOf(target), playerId: presId } });
    assert.equal(notPres.last().code, 'not_president');
    assert.equal(host.last('state').game.phase, 'nomination');
  });

  it('non si gioca prima che la partita inizi', () => {
    const hub = makeHub();
    const { host } = roomWith(hub, 5);
    hub.handle(host, { type: 'action', action: { type: 'vote', vote: true } });
    assert.equal(host.last().code, 'no_game');
  });

  for (const n of [5, 7, 10]) {
    it(`una partita completa con ${n} giocatori arriva alla fine usando solo le viste`, () => {
      const hub = makeHub();
      const { conns, host } = roomWith(hub, n);
      hub.handle(host, { type: 'startGame' });
      const rnd = lcg(n * 31);
      let steps = 0;
      while (host.last('state').room.status === STATUS.PLAYING) {
        assert.ok(steps++ < 2000, 'la partita deve finire');
        const actor = conns.find((c) => pickAction(c.last('state').game, () => 0));
        assert.ok(actor, 'qualcuno deve poter agire');
        const action = pickAction(actor.last('state').game, rnd);
        const before = actor.sent.length;
        hub.handle(actor, { type: 'action', action });
        assert.notEqual(actor.last().type, 'error', JSON.stringify(actor.last()));
        assert.ok(actor.sent.length > before);
      }
      const st = host.last('state');
      assert.equal(st.room.status, STATUS.FINISHED);
      assert.ok(st.game.winner);
      assert.equal(st.game.players.filter((p) => p.role).length, n, 'a fine partita i ruoli sono rivelati');

      // dopo la fine: di nuovo nella stanza e nuova partita
      hub.handle(host, { type: 'returnToLobby' });
      assert.equal(host.last('state').room.status, STATUS.LOBBY);
      assert.equal(host.last('state').game, null);
      hub.handle(host, { type: 'startGame' });
      assert.equal(host.last('state').room.gameNumber, 2);
    });
  }
});

describe('modalità di prova', () => {
  it('disattivata di default: niente posti finti né azioni per altri', () => {
    const hub = makeHub();
    const host = fakeConn();
    hub.handle(host, { type: 'createRoom', name: 'Fabio', password: 'abc', debug: true });
    assert.equal(host.last('state').room.debug, false);
    hub.handle(host, { type: 'debugAddPlayers', count: 4 });
    assert.equal(host.last().code, 'debug_disabled');
    assert.equal(host.sent.some((m) => m.type === 'debugState'), false);
  });

  it("con debug attivo l'host riempie la stanza, vede tutte le viste e gioca per tutti", () => {
    const hub = makeHub({ debug: true });
    const host = fakeConn();
    hub.handle(host, { type: 'createRoom', name: 'Fabio', password: 'abc', debug: true });
    hub.handle(host, { type: 'debugAddPlayers', count: 6 });
    assert.equal(host.last('state').room.players.length, 7);
    assert.deepEqual(
      host.last('state').room.players.map((p) => p.name).slice(1, 3),
      ['Prova 1', 'Prova 2'],
    );
    hub.handle(host, { type: 'startGame' });
    const rnd = lcg(3);
    let steps = 0;
    while (host.last('state').room.status === STATUS.PLAYING) {
      assert.ok(steps++ < 2000);
      const views = host.last('debugState').views;
      assert.equal(Object.keys(views).length, 7);
      const [id, v] = Object.entries(views).find(([, v]) => pickAction(v.game, () => 0));
      hub.handle(host, { type: 'debugAs', playerId: id, action: pickAction(v.game, rnd) });
      assert.notEqual(host.last().type, 'error', JSON.stringify(host.last()));
    }
    assert.ok(host.last('state').game.winner);
  });

  it('gli altri giocatori di una stanza di prova non ricevono le viste di tutti', () => {
    const hub = makeHub({ debug: true });
    const host = fakeConn();
    hub.handle(host, { type: 'createRoom', name: 'Fabio', password: 'abc', debug: true });
    const other = fakeConn();
    hub.handle(other, { type: 'joinRoom', code: host.last('joined').code, password: 'abc', name: 'Amico' });
    hub.handle(host, { type: 'debugAddPlayers', count: 3 });
    hub.handle(host, { type: 'startGame' });
    assert.equal(other.sent.some((m) => m.type === 'debugState'), false);
    hub.handle(other, { type: 'debugAs', playerId: idOf(host), action: { type: 'vote', vote: true } });
    assert.equal(other.last().code, 'not_host');
  });
});
