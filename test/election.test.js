import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTION, PHASE, eligibleChancellors } from '../src/engine/index.js';
import { act, elect, failElection, legislate, setup, defaultRoles, enact } from './helpers.js';

const base = (n = 7, opts = {}) => setup(n, { roles: defaultRoles(n), ...opts });

test('solo il Presidente candidato può nominare, e non se stesso', () => {
  const s = base();
  assert.throws(() => act(s, ACTION.NOMINATE, 'p1', { targetId: 'p2' }), { code: 'not_president' });
  assert.throws(() => act(s, ACTION.NOMINATE, 'p0', { targetId: 'p0' }), { code: 'ineligible_chancellor' });
  assert.throws(() => act(s, ACTION.NOMINATE, 'p0', { targetId: 'nessuno' }), { code: 'ineligible_chancellor' });
  const s2 = act(s, ACTION.NOMINATE, 'p0', { targetId: 'p3' });
  assert.equal(s2.phase, PHASE.ELECTION);
  assert.equal(s2.nomineeId, 'p3');
});

test('applyAction non modifica lo stato ricevuto', () => {
  const s = base();
  const before = structuredClone(s);
  act(s, ACTION.NOMINATE, 'p0', { targetId: 'p3' });
  assert.deepEqual(s, before);
});

test('maggioranza di Ja elegge, parità o maggioranza di Nein boccia', () => {
  let s = base(6);
  // 6 vivi: 3 Ja su 6 è parità -> bocciato
  s = elect(s, 'p1', { p0: true, p1: true, p2: true, p3: false, p4: false, p5: false });
  assert.equal(s.phase, PHASE.NOMINATION);
  assert.equal(s.electionTracker, 1);
  assert.equal(s.presidentId, 'p1');
  // 4 Ja su 6 -> eletto
  s = elect(s, 'p2', { p0: false, p1: true, p2: true, p3: true, p4: true, p5: false });
  assert.equal(s.phase, PHASE.LEGISLATIVE_PRESIDENT);
  assert.equal(s.chancellorId, 'p2');
  assert.deepEqual(s.lastElected, { presidentId: 'p1', chancellorId: 'p2' });
  const res = s.log.filter((e) => e.type === 'election_result');
  assert.equal(res.length, 2);
  assert.equal(res[0].passed, false);
  assert.equal(res[1].votes.p0, false);
});

test("il voto si può cambiare finché non hanno votato tutti; voto non booleano rifiutato", () => {
  let s = base(5);
  s = act(s, ACTION.NOMINATE, 'p0', { targetId: 'p1' });
  assert.throws(() => act(s, ACTION.VOTE, 'p1', { vote: 'ja' }), { code: 'invalid_vote' });
  s = act(s, ACTION.VOTE, 'p1', { vote: false });
  s = act(s, ACTION.VOTE, 'p1', { vote: true });
  for (const id of ['p0', 'p2', 'p3']) s = act(s, ACTION.VOTE, id, { vote: true });
  assert.equal(s.phase, PHASE.ELECTION);
  s = act(s, ACTION.VOTE, 'p4', { vote: false });
  assert.equal(s.phase, PHASE.LEGISLATIVE_PRESIDENT);
});

test('limiti di mandato: ultimo Presidente e ultimo Cancelliere eletti non nominabili', () => {
  let s = base(7, { president: 'p0' });
  s = elect(s, 'p3');
  s = legislate(s);
  // ora presidente p1; p0 (ex Presidente) e p3 (ex Cancelliere) ineleggibili
  assert.equal(s.presidentId, 'p1');
  const el = eligibleChancellors(s);
  assert.ok(!el.includes('p0'));
  assert.ok(!el.includes('p3'));
  assert.ok(!el.includes('p1'));
  assert.deepEqual(el, ['p2', 'p4', 'p5', 'p6']);
  // l'ex Cancelliere può però essere Presidente: non è un vincolo sulla presidenza
});

test('i limiti di mandato valgono per i governi eletti, non per quelli solo nominati', () => {
  let s = base(7);
  s = elect(s, 'p3', false); // bocciato
  assert.deepEqual(s.lastElected, { presidentId: null, chancellorId: null });
  assert.ok(eligibleChancellors(s).includes('p3'));
  assert.ok(eligibleChancellors(s).includes('p0'));
});

test('con 5 giocatori vivi solo l’ultimo Cancelliere è ineleggibile', () => {
  let s = base(5, { president: 'p0' });
  s = elect(s, 'p3');
  s = legislate(s);
  const el = eligibleChancellors(s);
  assert.ok(el.includes('p0'), 'ex Presidente eleggibile');
  assert.ok(!el.includes('p3'));
});

test('con 6 giocatori, dopo un’esecuzione (5 vivi) l’ex Presidente torna eleggibile', () => {
  // 6 giocatori: potere esecuzione alla 4ª legge fascista
  let s = base(6, { president: 'p0' });
  s.policies.fascist = 3;
  s = enact(s, 'F', 'p2'); // p0 Presidente, p2 Cancelliere, 4ª fascista -> esecuzione
  assert.equal(s.pendingPower, 'execution');
  s = act(s, ACTION.EXECUTE, 'p0', { targetId: 'p5' });
  assert.equal(s.presidentId, 'p1');
  const el = eligibleChancellors(s);
  assert.ok(el.includes('p0'));
  assert.ok(!el.includes('p2'));
  assert.ok(!el.includes('p5'), 'i morti non sono eleggibili');
});

test('la presidenza ruota a sinistra saltando i morti', () => {
  let s = base(7, { president: 'p5' });
  s.players[6].alive = false;
  s = failElection(s);
  assert.equal(s.presidentId, 'p0');
});

test('i giocatori giustiziati non votano e non agiscono', () => {
  let s = base(7);
  s.players[4].alive = false;
  s = act(s, ACTION.NOMINATE, 'p0', { targetId: 'p1' });
  assert.throws(() => act(s, ACTION.VOTE, 'p4', { vote: true }), { code: 'player_dead' });
  for (const id of ['p0', 'p1', 'p2', 'p3', 'p5']) s = act(s, ACTION.VOTE, id, { vote: true });
  assert.equal(s.phase, PHASE.ELECTION);
  s = act(s, ACTION.VOTE, 'p6', { vote: false });
  assert.equal(s.phase, PHASE.LEGISLATIVE_PRESIDENT, '5 Ja su 6 vivi');
});

test('azioni fuori fase o sconosciute vengono rifiutate', () => {
  const s = base();
  assert.throws(() => act(s, ACTION.VOTE, 'p1', { vote: true }), { code: 'wrong_phase' });
  assert.throws(() => act(s, 'dance', 'p0'), { code: 'invalid_action' });
  assert.throws(() => act(s, ACTION.NOMINATE, 'pippo', { targetId: 'p1' }), { code: 'unknown_player' });
});
