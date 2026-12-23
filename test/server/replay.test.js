import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Hub } from '../../src/server/hub.js';
import { fakeConn, makeHub, roomWith, startPlaying } from './helpers.js';

/** Fa giocare la partita fino alla fine usando solo le viste dei giocatori. */
function playToEnd(hub, conns, room, { until = () => false } = {}) {
  for (let step = 0; step < 3000 && room.status === 'playing' && !until(); step++) {
    let moved = false;
    for (const c of conns) {
      const g = c.last('state')?.game;
      const a = g?.availableActions.find((x) => !(x.type === 'vote' && x.hasVoted));
      if (!a) continue;
      const action = { type: a.type };
      if (a.targets) action.targetId = a.targets[step % a.targets.length];
      if (a.cardIndexes) action.cardIndex = a.cardIndexes[step % a.cardIndexes.length];
      if (a.type === 'vote') action.vote = step % 4 !== 0;
      if (a.type === 'vetoResponse') action.accept = false;
      hub.handle(c, { type: 'action', action });
      moved = true;
      break;
    }
    assert.ok(moved, 'qualcuno deve poter agire');
  }
}

describe('replay a fine partita', () => {
  it('prima della fine non esce nulla: né replay né seme né ruoli', () => {
    const hub = makeHub();
    const { code, host, conns } = roomWith(hub, 5);
    const t = fakeConn('7.7.7.7');
    hub.handle(t, { type: 'watchRoom', code, password: 'segreta' });
    startPlaying(hub, host, conns);
    const room = hub.rooms.get(code);
    playToEnd(hub, conns, room, { until: () => room.game.log.length > 8 });
    assert.equal(room.status, 'playing');
    for (const c of [...conns, t]) {
      hub.handle(c, { type: 'getReplay' });
      assert.equal(c.last().code, 'replay_unavailable');
      assert.ok(!c.sent.some((m) => m.type === 'replay'));
      // nessun messaggio contiene il registro delle azioni o il seme
      const text = JSON.stringify(c.sent);
      assert.ok(!text.includes('"record"') && !text.includes('"seed"') && !text.includes('"actions":['));
    }
    assert.ok(conns.every((c) => c.last('state').room.hasReplay === false));
    // lo stato pubblico resta senza ruoli per il tavolo
    assert.ok(t.last('table').game.players.every((p) => p.role === null));
  });

  it('a partita finita giocatori e tavolo ricevono il replay con i ruoli svelati', () => {
    const hub = makeHub();
    const { code, host, conns } = roomWith(hub, 5);
    const t = fakeConn('7.7.7.7');
    hub.handle(t, { type: 'watchRoom', code, password: 'segreta' });
    startPlaying(hub, host, conns);
    const room = hub.rooms.get(code);
    playToEnd(hub, conns, room);
    assert.equal(room.status, 'finished');
    assert.equal(conns[1].last('state').room.hasReplay, true);
    for (const c of [conns[1], t]) {
      hub.handle(c, { type: 'getReplay' });
      const r = c.last('replay');
      assert.ok(r, 'replay ricevuto');
      assert.equal(r.frames.length, room.record.actions.length + 1);
      assert.deepEqual(r.log, room.game.log);
      assert.ok(r.frames[0].players.every((p) => ['liberal', 'fascist', 'hitler'].includes(p.role)));
      assert.deepEqual(r.frames.at(-1).players.map((p) => p.role), room.game.players.map((p) => p.role));
      assert.equal(r.gameNumber, room.gameNumber);
    }
    // chi non è in stanza non lo riceve
    const stranger = fakeConn('9.9.9.9');
    hub.handle(stranger, { type: 'getReplay' });
    assert.equal(stranger.last().code, 'not_in_room');
  });

  it('il registro sopravvive al salvataggio e sparisce tornando alla sala', () => {
    const hub = makeHub();
    const { code, host, conns } = roomWith(hub, 5);
    startPlaying(hub, host, conns);
    const room = hub.rooms.get(code);
    playToEnd(hub, conns, room);
    const saved = JSON.parse(JSON.stringify(hub.snapshot()));
    const hub2 = new Hub({ seed: () => 42, store: { load: () => saved, save() {} } });
    const r2 = hub2.rooms.get(code);
    assert.equal(r2.record.actions.length, room.record.actions.length);
    hub.handle(host, { type: 'returnToLobby' });
    assert.equal(room.record, null);
    hub.handle(host, { type: 'getReplay' });
    assert.equal(host.last().code, 'replay_unavailable');
    assert.equal(host.last('state').room.hasReplay, false);
  });

  it('una stanza salvata prima del replay (senza registro) non lo offre', () => {
    const hub = makeHub();
    const { code, host, conns } = roomWith(hub, 5);
    startPlaying(hub, host, conns);
    const room = hub.rooms.get(code);
    playToEnd(hub, conns, room);
    room.record = null;
    hub.handle(host, { type: 'getReplay' });
    assert.equal(host.last().code, 'replay_unavailable');
  });
});
