import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import { createGame, applyAction } from '../../src/engine/index.js';
import { errorText, logText } from '../../public/js/i18n.js';

const srcFiles = ['src/engine/game.js', ...readdirSync('src/server').map((f) => `src/server/${f}`)];

describe('testi italiani della UI', () => {
  it('ogni codice di errore del motore e del server ha una traduzione', () => {
    const codes = new Set();
    for (const f of srcFiles) {
      for (const m of readFileSync(f, 'utf8').matchAll(/fail\('([a-z_]+)'/g)) codes.add(m[1]);
    }
    assert.ok(codes.size > 20);
    const missing = [...codes].filter((c) => errorText(c, null) === null || errorText(c, '__x') === '__x');
    assert.deepEqual(missing, []);
  });

  it('ogni riga della cronologia di partite casuali ha un testo', () => {
    const types = new Set();
    for (let seed = 1; seed <= 60; seed++) {
      const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].slice(0, 5 + (seed % 3));
      let s = createGame({ playerIds: ids, seed });
      for (let step = 0; step < 400 && s.phase !== 'game_over'; step++) {
        const pid = ids.find((id) => s.players.find((p) => p.id === id).alive && !(id in s.votes) && tryAny(s, id));
        if (!pid) break;
        s = tryAny(s, pid);
      }
      for (const e of s.log) {
        types.add(e.type);
        const text = logText(e, (id) => id.toUpperCase());
        assert.notEqual(text, e.type, `manca il testo per ${e.type}`);
      }
    }
    assert.ok(types.has('election_result') && types.has('policy_enacted'));
  });
});

// Prova azioni plausibili finché una è valida (basta per generare cronologie varie).
function tryAny(s, id) {
  const others = s.players.map((p) => p.id);
  const options = [
    ...others.map((t) => ({ type: 'nominate', targetId: t })),
    { type: 'vote', vote: s.round % 2 === 0 },
    { type: 'presidentDiscard', cardIndex: 0 },
    { type: 'chancellorEnact', cardIndex: 0 },
    { type: 'proposeVeto' },
    { type: 'vetoResponse', accept: true },
    { type: 'policyPeek' },
    ...others.flatMap((t) => [
      { type: 'investigate', targetId: t },
      { type: 'specialElection', targetId: t },
      { type: 'execute', targetId: t },
    ]),
  ];
  for (const a of options) {
    try {
      return applyAction(s, { ...a, playerId: id });
    } catch {
      /* non valida, prova la prossima */
    }
  }
  return null;
}
