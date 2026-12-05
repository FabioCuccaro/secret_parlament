import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTION, PHASE } from '../src/engine/index.js';
import { act, elect, enact, setup, defaultRoles, stackDeck } from './helpers.js';

function atFive(n = 7) {
  let s = setup(n, { roles: defaultRoles(n) });
  s.policies.fascist = 5;
  s = stackDeck(s, ['liberal', 'fascist', 'fascist']);
  s = elect(s, 'p3');
  return act(s, ACTION.PRESIDENT_DISCARD, 'p0', { cardIndex: 0 });
}

test('veto non disponibile prima di 5 leggi fasciste', () => {
  let s = setup(7, { roles: defaultRoles(7) });
  s.policies.fascist = 4;
  s = elect(s, 'p3');
  s = act(s, ACTION.PRESIDENT_DISCARD, 'p0', { cardIndex: 0 });
  assert.throws(() => act(s, ACTION.PROPOSE_VETO, 'p3'), { code: 'veto_locked' });
});

test('veto accettato: carte scartate e tracciato +1', () => {
  let s = atFive();
  assert.throws(() => act(s, ACTION.PROPOSE_VETO, 'p0'), { code: 'not_chancellor' });
  s = act(s, ACTION.PROPOSE_VETO, 'p3');
  assert.equal(s.phase, PHASE.VETO);
  assert.throws(() => act(s, ACTION.VETO_RESPONSE, 'p3', { accept: true }), { code: 'not_president' });
  s = act(s, ACTION.VETO_RESPONSE, 'p0', { accept: true });
  assert.equal(s.electionTracker, 1);
  assert.equal(s.policies.fascist, 5);
  assert.equal(s.phase, PHASE.NOMINATION);
  assert.equal(s.presidentId, 'p1');
  assert.deepEqual(s.lastElected, { presidentId: 'p0', chancellorId: 'p3' }, 'il governo era stato eletto');
  assert.equal(s.deck.length + s.discard.length, 17, 'nessuna carta persa (le 5 leggi iniziali sono fittizie)');
});

test('veto rifiutato: il Cancelliere deve promulgare e non può riproporlo', () => {
  let s = atFive();
  s = act(s, ACTION.PROPOSE_VETO, 'p3');
  s = act(s, ACTION.VETO_RESPONSE, 'p0', { accept: false });
  assert.equal(s.phase, PHASE.LEGISLATIVE_CHANCELLOR);
  assert.throws(() => act(s, ACTION.PROPOSE_VETO, 'p3'), { code: 'veto_already_rejected' });
  s = act(s, ACTION.CHANCELLOR_ENACT, 'p3', { cardIndex: 0 });
  assert.equal(s.phase, PHASE.GAME_OVER);
  assert.deepEqual(s.winner, { party: 'fascist', reason: 'fascist_policies' });
});

test('il veto che porta il tracciato a 3 provoca il caos', () => {
  let s = atFive();
  s.electionTracker = 2;
  s = stackDeck(s, ['liberal']); // la carta in cima sarà promulgata dal caos
  s = act(s, ACTION.PROPOSE_VETO, 'p3');
  s = act(s, ACTION.VETO_RESPONSE, 'p0', { accept: true });
  assert.equal(s.policies.liberal, 1);
  assert.equal(s.electionTracker, 0);
  assert.deepEqual(s.lastElected, { presidentId: null, chancellorId: null });
  assert.equal(s.phase, PHASE.NOMINATION);
});

test('5 leggi liberali: vincono i Liberali', () => {
  let s = setup(7, { roles: defaultRoles(7) });
  s.policies.liberal = 4;
  s = enact(s, 'L', 'p3');
  assert.deepEqual(s.winner, { party: 'liberal', reason: 'liberal_policies' });
});

test('6 leggi fasciste: vincono i Fascisti (nessun potere)', () => {
  let s = setup(7, { roles: defaultRoles(7) });
  s.policies.fascist = 5;
  s = enact(s, 'F', 'p3');
  assert.deepEqual(s.winner, { party: 'fascist', reason: 'fascist_policies' });
  assert.equal(s.pendingPower, null);
});

test('Hitler eletto Cancelliere dopo 3 leggi fasciste: vincono i Fascisti', () => {
  let s = setup(7, { roles: defaultRoles(7), president: 'p1' });
  s.policies.fascist = 3;
  s = elect(s, 'p0');
  assert.equal(s.phase, PHASE.GAME_OVER);
  assert.deepEqual(s.winner, { party: 'fascist', reason: 'hitler_elected' });
});

test('Hitler eletto Cancelliere con meno di 3 leggi fasciste: nessuna vittoria', () => {
  let s = setup(7, { roles: defaultRoles(7), president: 'p1' });
  s.policies.fascist = 2;
  s = elect(s, 'p0');
  assert.equal(s.phase, PHASE.LEGISLATIVE_PRESIDENT);
});

test('Hitler nominato ma bocciato: nessuna vittoria', () => {
  let s = setup(7, { roles: defaultRoles(7), president: 'p1' });
  s.policies.fascist = 3;
  s = elect(s, 'p0', false);
  assert.equal(s.phase, PHASE.NOMINATION);
});

test('dopo la fine nessuna azione è consentita', () => {
  let s = setup(7, { roles: defaultRoles(7), president: 'p1' });
  s.policies.fascist = 3;
  s = elect(s, 'p0');
  assert.throws(() => act(s, ACTION.NOMINATE, s.presidentId, { targetId: 'p2' }), { code: 'game_over' });
});
