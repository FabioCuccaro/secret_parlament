import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTION, PHASE, eligibleChancellors } from '../src/engine/index.js';
import { act, elect, failElection, legislate, setup, defaultRoles, totalCards } from './helpers.js';

test('tre elezioni fallite: caos, si promulga la carta in cima e il tracciato si azzera', () => {
  let s = setup(7, { roles: defaultRoles(7) });
  s = elect(s, 'p3');
  s = legislate(s); // stabilisce limiti di mandato p0/p3
  const top = s.deck[0];
  const before = { ...s.policies };
  s = failElection(s);
  s = failElection(s);
  assert.equal(s.electionTracker, 2);
  s = failElection(s);
  assert.equal(s.electionTracker, 0);
  assert.equal(s.policies[top], before[top] + 1);
  assert.ok(s.log.some((e) => e.type === 'chaos' && e.policy === top));
  assert.deepEqual(s.lastElected, { presidentId: null, chancellorId: null }, 'limiti di mandato dimenticati');
  assert.equal(s.phase, PHASE.NOMINATION);
  assert.equal(totalCards(s), 17);
  // tutti i vivi tranne il Presidente sono eleggibili
  assert.equal(eligibleChancellors(s).length, 6);
});

test('il caos ignora i poteri presidenziali', () => {
  let s = setup(9, { roles: defaultRoles(9), deck: ['F', 'F', 'F', 'F', 'L', 'L', 'L'] });
  // 9 giocatori: la 1ª legge fascista darebbe Indagine
  s = failElection(s);
  s = failElection(s);
  s = failElection(s);
  assert.equal(s.policies.fascist, 1);
  assert.equal(s.pendingPower, null);
  assert.equal(s.phase, PHASE.NOMINATION);
});

test('promulgare una legge azzera il tracciato elettorale', () => {
  let s = setup(7, { roles: defaultRoles(7) });
  s = failElection(s);
  s = failElection(s);
  assert.equal(s.electionTracker, 2);
  s = elect(s, s.players.find((p) => p.id !== s.presidentId).id);
  s = legislate(s);
  assert.equal(s.electionTracker, 0);
});

test('il caos con meno di 3 carte rimaste rimescola il mazzo', () => {
  let s = setup(7, { roles: defaultRoles(7) });
  // 3 carte nel mazzo, il resto negli scarti
  s.discard = s.deck.splice(3);
  s = failElection(s);
  s = failElection(s);
  s = failElection(s);
  assert.ok(s.deck.length >= 3);
  assert.equal(s.discard.length, 0);
  assert.ok(s.log.some((e) => e.type === 'deck_reshuffled'));
  assert.equal(totalCards(s), 17);
});

test('il caos può far vincere', () => {
  let s = setup(7, { roles: defaultRoles(7), deck: ['L', 'F', 'F', 'F', 'F'] });
  s.policies.liberal = 4;
  s = failElection(s);
  s = failElection(s);
  s = failElection(s);
  assert.equal(s.phase, PHASE.GAME_OVER);
  assert.deepEqual(s.winner, { party: 'liberal', reason: 'liberal_policies' });
});
