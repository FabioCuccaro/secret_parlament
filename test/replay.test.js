// Replay: rigiocare seme + azioni deve dare esattamente la stessa partita.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTION, PHASE, applyAction, availableActions, buildReplay, createGame, makeRecord, partyOf } from '../src/engine/index.js';
import { ids } from './helpers.js';

function choose(playerId, a, k) {
  switch (a.type) {
    case ACTION.VOTE:
      return { type: a.type, playerId, vote: k % 3 !== 0 };
    case ACTION.PRESIDENT_DISCARD:
    case ACTION.CHANCELLOR_ENACT:
      return { type: a.type, playerId, cardIndex: a.cardIndexes[k % a.cardIndexes.length] };
    case ACTION.VETO_RESPONSE:
      return { type: a.type, playerId, accept: k % 2 === 0 };
    case ACTION.PROPOSE_VETO:
    case ACTION.POLICY_PEEK:
      return { type: a.type, playerId };
    default:
      return { type: a.type, playerId, targetId: a.targets[k % a.targets.length] };
  }
}

function play(n, seed, sameParty) {
  const params = { playerIds: ids(n), seed, sameParty };
  let s = createGame(params);
  const record = makeRecord(params);
  let k = seed;
  while (s.phase !== PHASE.GAME_OVER) {
    const actors = s.players.filter((p) => p.alive).map((p) => ({ id: p.id, acts: availableActions(s, p.id) })).filter((x) => x.acts.length);
    const actor = actors[k++ % actors.length];
    const action = choose(actor.id, actor.acts[k % actor.acts.length], k);
    s = applyAction(s, action);
    record.actions.push(action);
  }
  return { s, record };
}

test('il replay ricostruisce la partita identica, passo per passo', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const n = 5 + (seed % 6);
    const { s, record } = play(n, seed, seed % 4 === 0 ? ['p1', 'p2'] : undefined);
    const replay = buildReplay(record);
    assert.equal(replay.frames.length, record.actions.length + 1);
    assert.deepEqual(replay.log, s.log, `registro uguale (seed ${seed})`);
    assert.deepEqual(replay.winner, s.winner);
    const last = replay.frames.at(-1);
    assert.equal(last.phase, PHASE.GAME_OVER);
    assert.deepEqual(last.players.map((p) => p.role), s.players.map((p) => p.role));
    assert.deepEqual(last.policies, s.policies);
    assert.equal(last.logLen, s.log.length);
    // ruoli svelati in ogni fotogramma, e mai cambiati
    for (const f of replay.frames) {
      assert.deepEqual(f.players.map((p) => p.role), s.players.map((p) => p.role));
      assert.ok(f.logLen >= 1 && f.logLen <= s.log.length);
      assert.ok(!('availableActions' in f) && !('log' in f) && !('knowledge' in f));
    }
    assert.equal(replay.frames[0].action, null);
    replay.frames.slice(1).forEach((f, i) => assert.deepEqual(f.action, record.actions[i]));
    if (seed % 4 === 0) assert.equal(partyOf(s.players[1].role), partyOf(s.players[2].role));
  }
});

test('i fotogrammi mostrano mano e voti nel momento giusto', () => {
  const { record } = play(7, 11);
  const { frames } = buildReplay(record);
  assert.ok(frames.some((f) => f.phase === PHASE.LEGISLATIVE_PRESIDENT && f.hand.length === 3));
  assert.ok(frames.some((f) => f.phase === PHASE.LEGISLATIVE_CHANCELLOR && f.hand.length === 2));
  const election = frames.filter((f) => f.phase === PHASE.ELECTION);
  assert.ok(election.length > 0 && election.every((f) => f.votes && typeof f.votes === 'object'));
  assert.ok(frames.filter((f) => f.phase !== PHASE.ELECTION).every((f) => f.votes === null));
});
