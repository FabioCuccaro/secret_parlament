import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, getPlayerView, ROLE_COUNTS, PHASE, RuleError } from '../src/engine/index.js';
import { ids, setup, defaultRoles } from './helpers.js';

test('ruoli corretti per 5–10 giocatori', () => {
  for (let n = 5; n <= 10; n++) {
    const s = createGame({ playerIds: ids(n), seed: n });
    const count = (r) => s.players.filter((p) => p.role === r).length;
    assert.equal(count('hitler'), 1, `n=${n}`);
    assert.equal(count('fascist'), ROLE_COUNTS[n].fascists, `n=${n}`);
    assert.equal(count('liberal'), ROLE_COUNTS[n].liberals, `n=${n}`);
  }
});

test('il mazzo ha 6 liberali e 11 fascisti', () => {
  const s = createGame({ playerIds: ids(7), seed: 3 });
  assert.equal(s.deck.length, 17);
  assert.equal(s.deck.filter((c) => c === 'liberal').length, 6);
  assert.equal(s.deck.filter((c) => c === 'fascist').length, 11);
});

test('numero di giocatori non valido', () => {
  assert.throws(() => createGame({ playerIds: ids(4) }), RuleError);
  assert.throws(() => createGame({ playerIds: ids(11) }), RuleError);
  assert.throws(() => createGame({ playerIds: ['a', 'a', 'b', 'c', 'd'] }), /duplicati/);
  assert.throws(() => createGame({ playerIds: ['a', 'b', 'c', 'd', ''] }), RuleError);
});

test('stesso seme, stessa partita; seme diverso, partita diversa', () => {
  const a = createGame({ playerIds: ids(8), seed: 'abc' });
  const b = createGame({ playerIds: ids(8), seed: 'abc' });
  const c = createGame({ playerIds: ids(8), seed: 'xyz' });
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
});

test('il primo Presidente è casuale ma può essere imposto', () => {
  const seen = new Set();
  for (let seed = 0; seed < 50; seed++) seen.add(createGame({ playerIds: ids(5), seed }).presidentId);
  assert.ok(seen.size > 1);
  const s = createGame({ playerIds: ids(5), firstPresidentId: 'p3' });
  assert.equal(s.presidentId, 'p3');
  assert.equal(s.phase, PHASE.NOMINATION);
});

function roleKnowledge(n) {
  const s = setup(n, { roles: defaultRoles(n) });
  const fascIds = s.players.filter((p) => p.role === 'fascist').map((p) => p.id);
  const libIds = s.players.filter((p) => p.role === 'liberal').map((p) => p.id);
  const known = (viewer) =>
    Object.fromEntries(getPlayerView(s, viewer).players.filter((p) => p.role).map((p) => [p.id, p.role]));
  return { s, fascIds, libIds, known };
}

test('5–6 giocatori: Hitler conosce i Fascisti e viceversa', () => {
  for (const n of [5, 6]) {
    const { fascIds, libIds, known } = roleKnowledge(n);
    assert.deepEqual(known('p0'), { p0: 'hitler', [fascIds[0]]: 'fascist' });
    assert.deepEqual(known(fascIds[0]), { p0: 'hitler', [fascIds[0]]: 'fascist' });
    for (const l of libIds) assert.deepEqual(known(l), { [l]: 'liberal' });
  }
});

test('7–10 giocatori: i Fascisti si conoscono e conoscono Hitler, Hitler non conosce nessuno', () => {
  for (const n of [7, 8, 9, 10]) {
    const { fascIds, libIds, known } = roleKnowledge(n);
    assert.deepEqual(known('p0'), { p0: 'hitler' });
    const expected = { p0: 'hitler', ...Object.fromEntries(fascIds.map((f) => [f, 'fascist'])) };
    for (const f of fascIds) assert.deepEqual(known(f), expected);
    for (const l of libIds) assert.deepEqual(known(l), { [l]: 'liberal' });
  }
});

test('regola della casa: due giocatori nello stesso partito, conteggi ufficiali intatti', () => {
  const party = (r) => (r === 'liberal' ? 'liberal' : 'fascist');
  const seen = new Set();
  for (let n = 5; n <= 10; n++) {
    for (let seed = 0; seed < 60; seed++) {
      const playerIds = ids(n);
      const pair = [playerIds[1], playerIds[n - 1]];
      const s = createGame({ playerIds, seed, sameParty: pair });
      const role = (id) => s.players.find((p) => p.id === id).role;
      assert.equal(party(role(pair[0])), party(role(pair[1])), `n=${n} seed=${seed}`);
      seen.add(party(role(pair[0])));
      const count = (r) => s.players.filter((p) => p.role === r).length;
      assert.equal(count('hitler'), 1);
      assert.equal(count('fascist'), ROLE_COUNTS[n].fascists);
      assert.equal(count('liberal'), ROLE_COUNTS[n].liberals);
    }
  }
  assert.deepEqual([...seen].sort(), ['fascist', 'liberal'], 'la fazione resta casuale');
});

test('regola della casa: coppia non valida rifiutata', () => {
  const playerIds = ids(5);
  assert.throws(() => createGame({ playerIds, sameParty: [playerIds[0], playerIds[0]] }), RuleError);
  assert.throws(() => createGame({ playerIds, sameParty: [playerIds[0], 'zzz'] }), RuleError);
  assert.throws(() => createGame({ playerIds, sameParty: [playerIds[0]] }), RuleError);
});
