import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { ACTION, PHASE } from '../../src/engine/index.js';
import { StatsStore, computeLeaderboard, nameKey, summarize } from '../../src/server/stats.js';
import { eligibleFirst, stackDeck } from '../helpers.js';
import { fakeConn, makeHub, roomWith, startPlaying } from './helpers.js';

let dir;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'parliament-stats-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Porta una partita vera (via hub) alla fine: 5 leggi fasciste già sul tavolo, la sesta decide. */
function playToEnd(hub, room, conns) {
  room.game.policies.fascist = 5;
  room.game = stackDeck(room.game, ['fascist', 'fascist', 'fascist']);
  const connOf = (id) => conns[room.players.findIndex((p) => p.id === id)];
  const g = () => room.game;
  const act = (id, action) => hub.handle(connOf(id), { type: 'action', action: { playerId: id, ...action } });
  act(g().presidentId, { type: ACTION.NOMINATE, targetId: eligibleFirst(g()) });
  for (const p of g().players) act(p.id, { type: ACTION.VOTE, vote: true });
  if (g().phase === PHASE.LEGISLATIVE_PRESIDENT) {
    act(g().presidentId, { type: ACTION.PRESIDENT_DISCARD, cardIndex: 0 });
    act(g().chancellorId, { type: ACTION.CHANCELLOR_ENACT, cardIndex: 0 });
  }
  assert.equal(g().phase, PHASE.GAME_OVER);
}

describe('statistiche', () => {
  it('nameKey ignora maiuscole, accenti e spazi doppi', () => {
    assert.equal(nameKey('  Élodie  Rossi '), nameKey('elodie rossi'));
    assert.notEqual(nameKey('Anna'), nameKey('Anna2'));
  });

  it('la classifica conta vittorie e ruoli per nome', () => {
    const game = (at, winner, rows) => ({ at, winner, reason: 'x', rounds: 3, players: rows.map(([name, role, won]) => ({ name, role, won })) });
    const games = [
      game(1, 'liberal', [['Anna', 'liberal', true], ['Bruno', 'fascist', false], ['Carla', 'hitler', false]]),
      game(2, 'fascist', [['anna', 'liberal', false], ['Bruno', 'hitler', true], ['Carla', 'fascist', true]]),
      game(3, 'fascist', [['ANNA', 'fascist', true], ['Bruno', 'liberal', false], ['Carla', 'liberal', false]]),
    ];
    const lb = computeLeaderboard(games);
    assert.equal(lb.length, 3);
    const anna = lb.find((r) => nameKey(r.name) === 'anna');
    assert.equal(anna.name, 'ANNA'); // ultima grafia usata
    assert.deepEqual([anna.games, anna.wins, anna.asLiberal, anna.winsLiberal, anna.asFascist, anna.winsFascist], [3, 2, 2, 1, 1, 1]);
    const bruno = lb.find((r) => r.name === 'Bruno');
    assert.deepEqual([bruno.asHitler, bruno.winsHitler], [1, 1]);
    assert.equal(lb[0].wins, 2); // ordinata per vittorie
    const s = summarize(games);
    assert.deepEqual([s.total, s.liberalWins, s.fascistWins, s.recent[0].at], [3, 1, 2, 3]);
    assert.equal(s.recent[0].hitler, null);
  });

  it('una partita finita viene salvata una volta sola, con Hitler, vincitore e motivo', () => {
    const stats = new StatsStore(dir);
    const hub = makeHub({ stats });
    const { conns, room } = roomWith(hub, 5);
    startPlaying(hub, conns[0], conns);
    playToEnd(hub, room, conns);
    assert.equal(stats.games.length, 1);
    const rec = stats.games[0];
    assert.equal(rec.players.length, 5);
    assert.equal(rec.players.filter((p) => p.role === 'hitler').length, 1);
    assert.equal(rec.winner, room.game.winner.party);
    assert.equal(rec.reason, room.game.winner.reason);
    for (const p of rec.players) assert.equal(p.won, (p.role === 'liberal' ? 'liberal' : 'fascist') === rec.winner);
    // altri messaggi dopo la fine non duplicano il record
    hub.handle(conns[1], { type: 'getStats' });
    assert.equal(stats.games.length, 1);
  });

  it('lo storico sopravvive al riavvio e getStats risponde ai giocatori seduti', () => {
    const hub = makeHub({ stats: new StatsStore(dir) });
    const { conns, room } = roomWith(hub, 5);
    startPlaying(hub, conns[0], conns);
    playToEnd(hub, room, conns);
    assert.deepEqual(readdirSync(dir), ['stats.json']);

    const hub2 = makeHub({ stats: new StatsStore(dir) });
    const { conns: c2 } = roomWith(hub2, 1);
    hub2.handle(c2[0], { type: 'getStats' });
    const msg = c2[0].last('stats');
    assert.equal(msg.total, 1);
    assert.equal(msg.leaderboard.length, 5);
    assert.equal(msg.leaderboard.reduce((n, r) => n + r.games, 0), 5);
    // niente token o id interni nella risposta
    assert.ok(!JSON.stringify(msg).includes('token'));

    const stranger = fakeConn();
    hub2.handle(stranger, { type: 'getStats' });
    assert.equal(stranger.last().type, 'error'); // serve essere in una stanza
  });

  it('le partite di prova non contano', () => {
    const stats = new StatsStore();
    const hub = makeHub({ stats, debug: true });
    const host = fakeConn();
    hub.handle(host, { type: 'createRoom', name: 'Prova', password: 'abc', debug: true });
    hub.handle(host, { type: 'debugAddPlayers', count: 4 });
    const room = [...hub.rooms.values()][0];
    assert.ok(room.debug);
    startPlaying(hub, host, [host]);
    room.game.policies.fascist = 5;
    room.game = stackDeck(room.game, ['fascist', 'fascist', 'fascist']);
    const pid = room.game.presidentId;
    hub.handle(host, { type: 'debugAs', playerId: pid, action: { type: ACTION.NOMINATE, targetId: eligibleFirst(room.game) } });
    for (const p of room.game.players) hub.handle(host, { type: 'debugAs', playerId: p.id, action: { type: ACTION.VOTE, vote: true } });
    if (room.game.phase === PHASE.LEGISLATIVE_PRESIDENT) {
      hub.handle(host, { type: 'debugAs', playerId: room.game.presidentId, action: { type: ACTION.PRESIDENT_DISCARD, cardIndex: 0 } });
      hub.handle(host, { type: 'debugAs', playerId: room.game.chancellorId, action: { type: ACTION.CHANCELLOR_ENACT, cardIndex: 0 } });
    }
    assert.equal(room.game.phase, PHASE.GAME_OVER);
    assert.equal(stats.games.length, 0);
  });
});
