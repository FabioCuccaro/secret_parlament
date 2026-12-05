import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MAX_TABLES_PER_ROOM } from '../../src/server/hub.js';
import { fakeConn, makeHub, roomWith, startPlaying } from './helpers.js';

describe('schermo tavolo', () => {
  it('si collega con codice e password e riceve solo la vista pubblica', () => {
    const hub = makeHub();
    const { code, host, conns } = roomWith(hub, 5);
    const t = fakeConn('7.7.7.7');
    hub.handle(t, { type: 'watchRoom', code, password: 'segreta' });
    assert.match(t.last('watching').token, /^[a-f0-9]{48}$/);
    assert.equal(t.last('table').game, null);
    assert.equal(t.last('table').room.players.length, 5);

    startPlaying(hub, host, conns);
    const view = t.last('table');
    assert.equal(view.game.you, null);
    assert.ok(view.game.players.every((p) => p.role === null && p.party === null));
    assert.equal(view.game.hand, null);
    assert.deepEqual(view.game.knowledge, []);
    assert.deepEqual(view.game.availableActions, []);
    // Il tavolo non è un giocatore: non può agire.
    hub.handle(t, { type: 'action', action: { type: 'nominate', targetId: 'x' } });
    assert.equal(t.last().code, 'not_in_room');
  });

  it('password sbagliata: stesso errore e conta nel limite tentativi', () => {
    const hub = makeHub();
    const { code } = roomWith(hub, 1);
    const t = fakeConn('8.8.8.8');
    hub.handle(t, { type: 'watchRoom', code, password: 'no' });
    assert.equal(t.last().code, 'wrong_credentials');
    assert.equal(hub.failures.get('8.8.8.8').length, 1);
  });

  it('si riconnette con il token tavolo, non con uno inventato', () => {
    const hub = makeHub();
    const { code } = roomWith(hub, 1);
    const t = fakeConn();
    hub.handle(t, { type: 'watchRoom', code, password: 'segreta' });
    const token = t.last('watching').token;
    hub.disconnect(t);
    const t2 = fakeConn();
    hub.handle(t2, { type: 'watchRoom', code, token });
    assert.equal(t2.last().type, 'table');
    const t3 = fakeConn();
    hub.handle(t3, { type: 'watchRoom', code, token: 'a'.repeat(48) });
    assert.equal(t3.last().code, 'invalid_session');
  });

  it('limita il numero di schermi tavolo e li avvisa se la stanza chiude', () => {
    const hub = makeHub();
    const { code, host } = roomWith(hub, 1);
    const tables = [];
    for (let i = 0; i < MAX_TABLES_PER_ROOM; i++) {
      const t = fakeConn();
      hub.handle(t, { type: 'watchRoom', code, password: 'segreta' });
      tables.push(t);
    }
    const extra = fakeConn();
    hub.handle(extra, { type: 'watchRoom', code, password: 'segreta' });
    assert.equal(extra.last().code, 'too_many_tables');
    hub.handle(host, { type: 'leave' });
    assert.equal(tables[0].last().type, 'roomClosed');
    assert.equal(hub.rooms.size, 0);
  });
});
