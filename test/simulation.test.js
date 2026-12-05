// Partite casuali complete: ogni giocatore sceglie a caso tra le azioni che la
// propria vista dichiara disponibili. Verifica invarianti e che la partita finisca.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTION, PHASE, applyAction, availableActions, createGame, getPlayerView, knownRoles } from '../src/engine/index.js';
import { ids } from './helpers.js';

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, arr) => arr[Math.floor(r() * arr.length)];

function choose(r, playerId, a) {
  switch (a.type) {
    case ACTION.VOTE:
      return { type: a.type, playerId, vote: r() < 0.6 };
    case ACTION.PRESIDENT_DISCARD:
    case ACTION.CHANCELLOR_ENACT:
      return { type: a.type, playerId, cardIndex: pick(r, a.cardIndexes) };
    case ACTION.VETO_RESPONSE:
      return { type: a.type, playerId, accept: r() < 0.5 };
    case ACTION.PROPOSE_VETO:
    case ACTION.POLICY_PEEK:
      return { type: a.type, playerId };
    default:
      return { type: a.type, playerId, targetId: pick(r, a.targets) };
  }
}

function checkInvariants(s) {
  const cards = s.deck.length + s.discard.length + s.hand.length + s.policies.liberal + s.policies.fascist;
  assert.equal(cards, 17, 'il numero totale di carte resta 17');
  assert.ok(s.electionTracker >= 0 && s.electionTracker < 3);
  assert.ok(s.policies.liberal <= 5 && s.policies.fascist <= 6);
  if (s.phase !== PHASE.GAME_OVER) {
    assert.ok(s.deck.length >= 3 || s.phase !== PHASE.NOMINATION, 'mazzo sempre con almeno 3 carte a inizio turno');
    assert.ok(s.players.find((p) => p.id === s.presidentId).alive, 'il Presidente è vivo');
  }
  if (s.phase === PHASE.LEGISLATIVE_PRESIDENT) assert.equal(s.hand.length, 3);
  if (s.phase === PHASE.LEGISLATIVE_CHANCELLOR || s.phase === PHASE.VETO) assert.equal(s.hand.length, 2);
  for (const p of s.players) {
    const v = getPlayerView(s, p.id);
    const known = knownRoles(s, p.id);
    for (const vp of v.players) assert.equal(vp.role, known[vp.id] ?? null);
    assert.ok(!('deck' in v) && !('rng' in v));
  }
}

test('500 partite casuali con 5–10 giocatori terminano rispettando le regole', () => {
  const reasons = new Set();
  for (let seed = 1; seed <= 500; seed++) {
    const n = 5 + (seed % 6);
    const r = rng(seed * 7919);
    let s = createGame({ playerIds: ids(n), seed });
    let steps = 0;
    while (s.phase !== PHASE.GAME_OVER) {
      assert.ok(++steps < 2000, `partita ${seed} non termina`);
      const actors = s.players
        .filter((p) => p.alive)
        .map((p) => ({ id: p.id, acts: availableActions(s, p.id) }))
        .filter((x) => x.acts.length > 0);
      assert.ok(actors.length > 0, `nessuno può agire (seed ${seed}, fase ${s.phase})`);
      const actor = pick(r, actors);
      s = applyAction(s, choose(r, actor.id, pick(r, actor.acts)));
      if (steps % 10 === 0 || s.phase === PHASE.GAME_OVER) checkInvariants(s);
    }
    reasons.add(s.winner.reason);
  }
  assert.deepEqual(
    [...reasons].sort(),
    ['fascist_policies', 'hitler_elected', 'hitler_executed', 'liberal_policies'],
    'tutte le condizioni di vittoria sono state raggiunte almeno una volta',
  );
});
