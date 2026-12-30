import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { GAMES } from '../../src/games/index.js';

const { lanterne, sincro } = GAMES;
const rand = () => 0; // mescolata ripetibile

describe('Lanterne', () => {
  const make = (n = 3) => {
    const s = lanterne.create({ playerIds: ['a', 'b', 'c', 'd', 'e'].slice(0, n), rand });
    s.turn = 0;
    return s;
  };
  const card = (id, color, rank) => ({ id, color, rank, knownColor: false, knownRank: false });

  it('distribuisce 5 carte fino a 3 giocatori, 4 da 4 in su', () => {
    assert.equal(make(3).hands.a.length, 5);
    assert.equal(make(4).hands.a.length, 4);
    assert.equal(make(3).deck.length, 50 - 15);
  });

  it('non mostra al giocatore le proprie carte, solo gli indizi ricevuti', () => {
    const s = make();
    let v = lanterne.view(s, 'b');
    assert.deepEqual(Object.keys(v.hands.b[0]), ['id']);
    assert.ok(v.hands.a[0].color);
    lanterne.act(s, 'a', { type: 'clue', targetId: 'b', rank: s.hands.b[0].rank });
    v = lanterne.view(s, 'b');
    assert.equal(v.hands.b[0].rank, s.hands.b[0].rank);
    assert.equal(v.hands.b[0].color, undefined);
    assert.equal(s.clues, 7);
  });

  it('rifiuta mosse fuori turno, indizi vuoti e scarti a indizi pieni', () => {
    const s = make();
    assert.throws(() => lanterne.act(s, 'b', { type: 'play', cardId: s.hands.b[0].id }), { code: 'not_your_turn' });
    assert.throws(() => lanterne.act(s, 'a', { type: 'discard', cardId: s.hands.a[0].id }), { code: 'clues_full' });
    s.hands.b = [card(1, 'rosso', 1)];
    assert.throws(() => lanterne.act(s, 'a', { type: 'clue', targetId: 'b', color: 'blu' }), { code: 'empty_clue' });
    assert.throws(() => lanterne.act(s, 'a', { type: 'clue', targetId: 'a', rank: 1 }), { code: 'invalid_target' });
  });

  it('gioca carte giuste e sbagliate, e il terzo errore chiude la partita', () => {
    const s = make(2);
    s.hands.a = [card(901, 'rosso', 1), card(902, 'blu', 3)];
    s.hands.b = [card(903, 'blu', 4), card(904, 'blu', 5)];
    lanterne.act(s, 'a', { type: 'play', cardId: 901 });
    assert.equal(s.stacks.rosso, 1);
    lanterne.act(s, 'b', { type: 'play', cardId: 903 });
    lanterne.act(s, 'a', { type: 'play', cardId: 902 });
    assert.equal(s.errors, 2);
    lanterne.act(s, 'b', { type: 'play', cardId: 904 });
    assert.deepEqual(s.over, { reason: 'errors', score: 1, max: 25 });
  });

  it('finito il mazzo, ognuno ha ancora un turno', () => {
    const s = make(2);
    s.deck = [s.deck[0]];
    s.clues = 0;
    lanterne.act(s, 'a', { type: 'discard', cardId: s.hands.a[0].id });
    assert.equal(s.finalTurns, 2);
    lanterne.act(s, 'b', { type: 'discard', cardId: s.hands.b[0].id });
    assert.equal(s.over, null);
    lanterne.act(s, 'a', { type: 'discard', cardId: s.hands.a[0].id });
    assert.equal(s.over.reason, 'deck');
  });
});

describe('Sincro', () => {
  const make = (hands) => {
    const s = sincro.create({ playerIds: Object.keys(hands), rand });
    s.hands = structuredClone(hands);
    for (const id of s.order) sincro.act(s, id, { type: 'ready' }, rand);
    return s;
  };

  it('si gioca solo quando tutti sono pronti, e solo la carta più bassa', () => {
    const s = sincro.create({ playerIds: ['a', 'b'], rand });
    assert.throws(() => sincro.act(s, 'a', { type: 'play', card: s.hands.a[0] }, rand), { code: 'not_now' });
    const t = make({ a: [10, 20], b: [30] });
    assert.throws(() => sincro.act(t, 'a', { type: 'play', card: 20 }, rand), { code: 'invalid_card' });
  });

  it('una carta troppo alta costa una vita e scarta le più basse', () => {
    const s = make({ a: [10, 40], b: [30, 50] });
    sincro.act(s, 'b', { type: 'play', card: 30 }, rand);
    assert.equal(s.lives, 1);
    assert.deepEqual(s.hands.a, [40]);
    assert.deepEqual(s.lost, [10]);
    sincro.act(s, 'b', { type: 'play', card: 50 }, rand);
    assert.deepEqual(s.over, { won: false, level: 1 });
  });

  it('superato il livello si passa al successivo; il livello 2 regala un sospiro', () => {
    const s = make({ a: [1], b: [2] });
    sincro.act(s, 'a', { type: 'play', card: 1 }, rand);
    sincro.act(s, 'b', { type: 'play', card: 2 }, rand);
    assert.equal(s.level, 2);
    assert.equal(s.playing, false);
    assert.equal(s.hands.a.length, 2);
    for (const id of ['a', 'b']) sincro.act(s, id, { type: 'ready' }, rand);
    s.hands = { a: [1], b: [2] };
    sincro.act(s, 'a', { type: 'play', card: 1 }, rand);
    sincro.act(s, 'b', { type: 'play', card: 2 }, rand);
    assert.equal(s.sighs, 2);
  });

  it('il sospiro serve il sì di tutti e scarta la più bassa di ognuno', () => {
    const s = make({ a: [10, 60], b: [30, 70] });
    sincro.act(s, 'a', { type: 'sigh' }, rand);
    assert.deepEqual(s.hands.a, [10, 60]);
    sincro.act(s, 'b', { type: 'sigh' }, rand);
    assert.deepEqual([s.hands.a, s.hands.b, s.sighs], [[60], [70], 0]);
  });

  it('nessuno vede le carte degli altri', () => {
    const s = make({ a: [10], b: [30] });
    const v = sincro.view(s, 'a');
    assert.deepEqual(v.hand, [10]);
    assert.deepEqual(v.counts, { a: 1, b: 1 });
    assert.ok(!JSON.stringify(v).includes('30'));
  });
});
