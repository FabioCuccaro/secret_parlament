import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createGame, applyAction, getPublicView } from '../../src/engine/index.js';
import { GAME_TABS, isGameTab, revealData, revealIndex } from '../../public/js/phone.js';

const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];

function startElection() {
  let s = createGame({ playerIds: ids, seed: 11 });
  const v = getPublicView(s);
  const target = ids.find((id) => id !== v.presidentId);
  s = applyAction(s, { type: 'nominate', playerId: v.presidentId, targetId: target });
  return s;
}

describe('telefono: schede e rivelazione del voto', () => {
  it('ha le tre schede e rifiuta quelle sconosciute', () => {
    assert.deepEqual(GAME_TABS.map((t) => t.id), ['act', 'board', 'people']);
    assert.equal(isGameTab('board'), true);
    assert.equal(isGameTab('altro'), false);
  });

  it('non c’è rivelazione prima che finisca il voto', () => {
    const s = startElection();
    assert.equal(revealData(getPublicView(s)), null);
    const s2 = applyAction(s, { type: 'vote', playerId: 'a', vote: true });
    assert.equal(revealData(getPublicView(s2)), null);
  });

  it('a voto concluso dà esito, conteggio e voti in ordine di turno', () => {
    let s = startElection();
    ids.forEach((id, i) => {
      s = applyAction(s, { type: 'vote', playerId: id, vote: i < 5 });
    });
    const r = revealData(getPublicView(s));
    assert.ok(r);
    assert.equal(r.passed, true);
    assert.equal(r.ja, 5);
    assert.equal(r.nein, 2);
    assert.equal(r.votes.length, 7);
    assert.equal(typeof r.key, 'number');
  });

  it('un voto bocciato è segnalato come tale, e la chiave cambia a ogni votazione', () => {
    let s = startElection();
    for (const id of ids) s = applyAction(s, { type: 'vote', playerId: id, vote: false });
    const v1 = getPublicView(s);
    const r = revealData(v1);
    assert.equal(r.passed, false);
    const k1 = revealIndex(v1);
    // nuovo turno: la rivelazione sparisce alla nuova nomina
    const v = getPublicView(s);
    const target = ids.find((id) => id !== v.presidentId && id !== v.nomineeId);
    s = applyAction(s, { type: 'nominate', playerId: v.presidentId, targetId: target });
    assert.equal(revealData(getPublicView(s)), null);
    for (const id of ids) s = applyAction(s, { type: 'vote', playerId: id, vote: false });
    assert.notEqual(revealIndex(getPublicView(s)), k1);
  });
});
