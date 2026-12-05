import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createGame, applyAction, getPublicView } from '../../src/engine/index.js';
import { STEPS, stepIndex, whoActs } from '../../public/js/turn.js';

const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];

describe('spiegazione del turno', () => {
  it('segue le fasi del motore dal primo all’ultimo passo', () => {
    let s = createGame({ playerIds: ids, seed: 7 });
    let v = getPublicView(s);
    assert.equal(stepIndex(v.phase), 0);
    assert.deepEqual(whoActs(v).ids, [v.presidentId]);

    const target = ids.find((id) => id !== v.presidentId);
    s = applyAction(s, { type: 'nominate', playerId: v.presidentId, targetId: target });
    v = getPublicView(s);
    assert.equal(stepIndex(v.phase), 1);
    assert.equal(whoActs(v).ids.length, 7);

    s = applyAction(s, { type: 'vote', playerId: 'a', vote: true });
    assert.equal(whoActs(getPublicView(s)).ids.length, 6);
    for (const id of ids.slice(1)) s = applyAction(s, { type: 'vote', playerId: id, vote: true });
    v = getPublicView(s);
    assert.equal(v.phase, 'legislative_president');
    assert.equal(stepIndex(v.phase), 2);
    assert.deepEqual(whoActs(v).ids, [v.presidentId]);

    s = applyAction(s, { type: 'presidentDiscard', playerId: v.presidentId, cardIndex: 0 });
    v = getPublicView(s);
    assert.equal(v.phase, 'legislative_chancellor');
    assert.deepEqual(whoActs(v).ids, [v.chancellorId]);
  });

  it('indica 4 passi e nessun passo a partita finita', () => {
    assert.equal(STEPS.length, 4);
    assert.equal(stepIndex('game_over'), -1);
    assert.deepEqual(whoActs({ phase: 'game_over', players: [] }).ids, []);
  });
});
