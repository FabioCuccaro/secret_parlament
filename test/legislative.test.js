import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTION, PHASE } from '../src/engine/index.js';
import { act, elect, legislate, setup, defaultRoles, totalCards } from './helpers.js';

test('sessione legislativa: il Presidente pesca 3, scarta 1; il Cancelliere promulga 1 di 2', () => {
  let s = setup(7, { roles: defaultRoles(7), deck: ['F', 'L', 'F', 'L', 'L', 'F', 'F'] });
  s = elect(s, 'p3');
  assert.deepEqual(s.hand, ['fascist', 'liberal', 'fascist']);
  assert.equal(s.deck.length, 4);
  assert.throws(() => act(s, ACTION.PRESIDENT_DISCARD, 'p3', { cardIndex: 0 }), { code: 'not_president' });
  assert.throws(() => act(s, ACTION.PRESIDENT_DISCARD, 'p0', { cardIndex: 3 }), { code: 'invalid_card' });
  s = act(s, ACTION.PRESIDENT_DISCARD, 'p0', { cardIndex: 0 });
  assert.equal(s.phase, PHASE.LEGISLATIVE_CHANCELLOR);
  assert.deepEqual(s.hand, ['liberal', 'fascist']);
  assert.deepEqual(s.discard, ['fascist']);
  assert.throws(() => act(s, ACTION.CHANCELLOR_ENACT, 'p0', { cardIndex: 0 }), { code: 'not_chancellor' });
  s = act(s, ACTION.CHANCELLOR_ENACT, 'p3', { cardIndex: 0 });
  assert.deepEqual(s.policies, { liberal: 1, fascist: 0 });
  assert.deepEqual(s.discard, ['fascist', 'fascist']);
  assert.equal(s.phase, PHASE.NOMINATION);
  assert.equal(s.presidentId, 'p1');
});

test('fine sessione con meno di 3 carte: rimescolamento di mazzo + scarti', () => {
  let s = setup(7, { roles: defaultRoles(7) });
  // lascia 5 carte nel mazzo, il resto negli scarti
  s.discard = s.deck.splice(5);
  s = elect(s, 'p3');
  s = legislate(s);
  // 5 - 3 = 2 < 3 -> rimescolamento
  assert.equal(s.discard.length, 0);
  assert.equal(s.deck.length, 16);
  assert.ok(s.log.some((e) => e.type === 'deck_reshuffled'));
  assert.equal(totalCards(s), 17);
});

test('con esattamente 3 carte rimaste non si rimescola', () => {
  let s = setup(7, { roles: defaultRoles(7) });
  s.discard = s.deck.splice(6);
  s = elect(s, 'p3');
  s = legislate(s);
  assert.equal(s.deck.length, 3);
  assert.ok(!s.log.some((e) => e.type === 'deck_reshuffled'));
});

test('gli scarti non compaiono nel registro pubblico', () => {
  let s = setup(7, { roles: defaultRoles(7) });
  s = elect(s, 'p3');
  s = legislate(s);
  const pres = s.log.find((e) => e.type === 'president_discarded');
  assert.deepEqual(Object.keys(pres).sort(), ['round', 'seq', 'type']);
});
