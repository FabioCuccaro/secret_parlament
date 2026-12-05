import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTION, PHASE, POWER, getPlayerView } from '../src/engine/index.js';
import { act, enact, setup, defaultRoles, failElection } from './helpers.js';

/** Porta la partita a n leggi fasciste promulgate da un governo e restituisce il potere ottenuto. */
function powerAt(players, fascistCount) {
  let s = setup(players, { roles: defaultRoles(players) });
  s.policies.fascist = fascistCount - 1;
  s = enact(s, 'F', 'p3');
  return s.pendingPower;
}

test('poteri presidenziali per numero di giocatori', () => {
  const expected = {
    5: [null, null, 'policy_peek', 'execution', 'execution'],
    6: [null, null, 'policy_peek', 'execution', 'execution'],
    7: [null, 'investigate', 'special_election', 'execution', 'execution'],
    8: [null, 'investigate', 'special_election', 'execution', 'execution'],
    9: ['investigate', 'investigate', 'special_election', 'execution', 'execution'],
    10: ['investigate', 'investigate', 'special_election', 'execution', 'execution'],
  };
  for (const [n, track] of Object.entries(expected)) {
    track.forEach((power, i) => assert.equal(powerAt(Number(n), i + 1), power, `n=${n}, legge ${i + 1}`));
  }
});

test('le leggi liberali non danno poteri', () => {
  let s = setup(9, { roles: defaultRoles(9) });
  s = enact(s, 'L', 'p3');
  assert.equal(s.pendingPower, null);
  assert.equal(s.phase, PHASE.NOMINATION);
});

test('Indagine: il Presidente vede il partito (Hitler risulta fascista), mai due volte lo stesso', () => {
  let s = setup(9, { roles: defaultRoles(9), president: 'p4' });
  s = enact(s, 'F', 'p5');
  assert.equal(s.pendingPower, POWER.INVESTIGATE);
  assert.throws(() => act(s, ACTION.INVESTIGATE, 'p5', { targetId: 'p0' }), { code: 'not_president' });
  assert.throws(() => act(s, ACTION.INVESTIGATE, 'p4', { targetId: 'p4' }), { code: 'invalid_target' });
  assert.throws(() => act(s, ACTION.EXECUTE, 'p4', { targetId: 'p0' }), { code: 'wrong_power' });
  s = act(s, ACTION.INVESTIGATE, 'p4', { targetId: 'p0' });
  const k = s.knowledge.p4.find((e) => e.type === 'investigation');
  assert.deepEqual({ targetId: k.targetId, party: k.party }, { targetId: 'p0', party: 'fascist' });
  const v = getPlayerView(s, 'p4');
  assert.equal(v.players[0].party, 'fascist');
  assert.equal(v.players[0].role, null, 'il ruolo Hitler non viene rivelato');
  // altri non vedono il risultato
  assert.equal(getPlayerView(s, 'p6').players[0].party, null);
  assert.equal(s.presidentId, 'p5');
  // seconda indagine (2ª fascista): p0 non più indagabile
  s = enact(s, 'F', 'p6');
  assert.equal(s.pendingPower, POWER.INVESTIGATE);
  assert.throws(() => act(s, ACTION.INVESTIGATE, 'p5', { targetId: 'p0' }), { code: 'invalid_target' });
  s = act(s, ACTION.INVESTIGATE, 'p5', { targetId: 'p8' });
  assert.equal(s.knowledge.p5.find((e) => e.type === 'investigation').party, 'liberal');
});

test('Elezione Speciale: il prescelto è Presidente, poi si riprende dalla sinistra di chi l’ha indetta', () => {
  let s = setup(7, { roles: defaultRoles(7), president: 'p2' });
  s.policies.fascist = 2;
  s = enact(s, 'F', 'p3');
  assert.equal(s.pendingPower, POWER.SPECIAL_ELECTION);
  // può scegliere anche un giocatore con limite di mandato (p3 era Cancelliere)
  s = act(s, ACTION.SPECIAL_ELECTION, 'p2', { targetId: 'p3' });
  assert.equal(s.presidentId, 'p3');
  assert.ok(s.log.at(-1).special);
  s = failElection(s);
  assert.equal(s.presidentId, 'p3', 'p3 torna Presidente nel suo turno normale');
  s = failElection(s);
  assert.equal(s.presidentId, 'p4');
});

test('Elezione Speciale verso il giocatore successivo: presiede due volte di fila', () => {
  let s = setup(7, { roles: defaultRoles(7), president: 'p2' });
  s.policies.fascist = 2;
  s = enact(s, 'F', 'p5');
  s = act(s, ACTION.SPECIAL_ELECTION, 'p2', { targetId: 'p6' });
  assert.equal(s.presidentId, 'p6');
  s = failElection(s);
  assert.equal(s.presidentId, 'p3');
});

test('Anteprima: il Presidente vede le prime 3 carte, l’ordine non cambia', () => {
  let s = setup(5, { roles: defaultRoles(5) });
  s.policies.fascist = 2;
  s = enact(s, 'F', 'p3');
  assert.equal(s.pendingPower, POWER.POLICY_PEEK);
  const top = s.deck.slice(0, 3);
  s = act(s, ACTION.POLICY_PEEK, 'p0');
  assert.deepEqual(s.knowledge.p0.at(-1).cards, top);
  assert.deepEqual(s.deck.slice(0, 3), top);
  assert.equal(s.phase, PHASE.NOMINATION);
  assert.equal(getPlayerView(s, 'p1').knowledge.length, 0);
});

test('Esecuzione: il giocatore è eliminato senza rivelarne il ruolo', () => {
  let s = setup(7, { roles: defaultRoles(7) });
  s.policies.fascist = 3;
  s = enact(s, 'F', 'p3');
  assert.equal(s.pendingPower, POWER.EXECUTION);
  s = act(s, ACTION.EXECUTE, 'p0', { targetId: 'p6' });
  assert.equal(s.players[6].alive, false);
  assert.equal(s.phase, PHASE.NOMINATION);
  const v = getPlayerView(s, 'p5');
  assert.equal(v.players[6].alive, false);
  assert.equal(v.players[6].role, null);
  assert.ok(!('role' in s.log.at(-2)), 'il registro non contiene il ruolo');
});

test('Esecuzione di Hitler: vincono i Liberali', () => {
  let s = setup(7, { roles: defaultRoles(7), president: 'p3' });
  s.policies.fascist = 3;
  s = enact(s, 'F', 'p4');
  s = act(s, ACTION.EXECUTE, 'p3', { targetId: 'p0' });
  assert.equal(s.phase, PHASE.GAME_OVER);
  assert.deepEqual(s.winner, { party: 'liberal', reason: 'hitler_executed' });
});

test('non si può giustiziare se stessi né un morto', () => {
  let s = setup(7, { roles: defaultRoles(7) });
  s.players[6].alive = false;
  s.policies.fascist = 3;
  s = enact(s, 'F', 'p3');
  assert.throws(() => act(s, ACTION.EXECUTE, 'p0', { targetId: 'p0' }), { code: 'invalid_target' });
  assert.throws(() => act(s, ACTION.EXECUTE, 'p0', { targetId: 'p6' }), { code: 'invalid_target' });
});
