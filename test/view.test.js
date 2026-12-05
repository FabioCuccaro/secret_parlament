import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTION, PHASE, getPlayerView, getPublicView } from '../src/engine/index.js';
import { act, elect, setup, defaultRoles } from './helpers.js';

const base = () => setup(7, { roles: defaultRoles(7) });

test('la vista non contiene mai il mazzo, il seme o la conoscenza altrui', () => {
  const s = base();
  const v = getPlayerView(s, 'p6');
  for (const key of ['deck', 'discard', 'rng', 'votes']) assert.ok(!(key in v), key);
  assert.equal(v.deckCount, 17);
  assert.deepEqual(v.you, { id: 'p6', role: 'liberal', party: 'liberal', alive: true });
  assert.deepEqual(v.knowledge, []);
  assert.equal(v.players.filter((p) => p.role).length, 1);
});

test('vista pubblica: nessun ruolo, nessuna mano, nessuna azione', () => {
  let s = base();
  s = elect(s, 'p3');
  const v = getPublicView(s);
  assert.equal(v.you, null);
  assert.equal(v.hand, null);
  assert.ok(v.players.every((p) => p.role === null && p.party === null));
  assert.deepEqual(v.availableActions, []);
});

test('le carte in mano le vede solo chi le ha', () => {
  let s = base();
  s = elect(s, 'p3');
  assert.equal(getPlayerView(s, 'p0').hand.length, 3);
  assert.equal(getPlayerView(s, 'p3').hand, null);
  assert.equal(getPlayerView(s, 'p5').hand, null);
  assert.equal(getPlayerView(s, 'p5').handCount, 3);
  s = act(s, ACTION.PRESIDENT_DISCARD, 'p0', { cardIndex: 0 });
  assert.equal(getPlayerView(s, 'p0').hand, null);
  assert.equal(getPlayerView(s, 'p3').hand.length, 2);
  // il Presidente ricorda cosa ha pescato e passato; il Cancelliere cosa ha ricevuto
  assert.deepEqual(getPlayerView(s, 'p0').knowledge.map((k) => k.type), ['president_drew', 'president_discarded']);
  assert.deepEqual(getPlayerView(s, 'p3').knowledge.map((k) => k.type), ['chancellor_received']);
  assert.deepEqual(getPlayerView(s, 'p5').knowledge, []);
});

test('durante il voto si vede chi ha votato ma non cosa', () => {
  let s = base();
  s = act(s, ACTION.NOMINATE, 'p0', { targetId: 'p3' });
  s = act(s, ACTION.VOTE, 'p2', { vote: false });
  const v = getPlayerView(s, 'p5');
  assert.equal(v.players[2].hasVoted, true);
  assert.equal(v.players[1].hasVoted, false);
  assert.ok(!JSON.stringify(v).includes('"p2":false'));
  assert.deepEqual(v.availableActions, [{ type: ACTION.VOTE, hasVoted: false }]);
});

test('azioni disponibili per ruolo di governo', () => {
  let s = base();
  assert.deepEqual(getPlayerView(s, 'p0').availableActions, [
    { type: ACTION.NOMINATE, targets: ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'] },
  ]);
  assert.deepEqual(getPlayerView(s, 'p1').availableActions, []);
  s = elect(s, 'p3');
  assert.deepEqual(getPlayerView(s, 'p0').availableActions, [{ type: ACTION.PRESIDENT_DISCARD, cardIndexes: [0, 1, 2] }]);
});

test('a fine partita tutti i ruoli sono rivelati', () => {
  let s = setup(7, { roles: defaultRoles(7), president: 'p1' });
  s.policies.fascist = 3;
  s = elect(s, 'p0');
  assert.equal(s.phase, PHASE.GAME_OVER);
  for (const v of [getPlayerView(s, 'p6'), getPublicView(s)]) {
    assert.deepEqual(
      v.players.map((p) => p.role),
      defaultRoles(7),
    );
    assert.deepEqual(v.winner, { party: 'fascist', reason: 'hitler_elected' });
  }
});

test('giocatore sconosciuto', () => {
  assert.throws(() => getPlayerView(base(), 'pippo'));
});
