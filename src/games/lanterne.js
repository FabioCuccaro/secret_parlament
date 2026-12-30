// Lanterne: cooperativo per 2-5 giocatori. Si vedono le carte degli altri, non
// le proprie; si accendono pile da 1 a 5, una per colore.

import { fail, shuffle } from './common.js';

export const COLORS = Object.freeze(['rosso', 'giallo', 'verde', 'blu', 'viola']);
export const EXTRA_COLOR = 'rosa';
export const COPIES = Object.freeze({ 1: 3, 2: 2, 3: 2, 4: 2, 5: 1 });
export const MAX_CLUES = 8;
export const MAX_ERRORS = 3;

export const info = { id: 'lanterne', name: 'Lanterne', minPlayers: 2, maxPlayers: 5 };

export function create({ playerIds, options = {}, rand }) {
  const colors = options.sixth ? [...COLORS, EXTRA_COLOR] : [...COLORS];
  const cards = [];
  let id = 0;
  for (const color of colors)
    for (const [rank, copies] of Object.entries(COPIES))
      for (let i = 0; i < copies; i++) cards.push({ id: ++id, color, rank: Number(rank), knownColor: false, knownRank: false });
  const deck = shuffle(cards, rand);
  const size = playerIds.length <= 3 ? 5 : 4;
  const hands = {};
  for (const p of playerIds) hands[p] = deck.splice(0, size);
  return {
    order: [...playerIds],
    turn: rand(playerIds.length),
    colors,
    deck,
    hands,
    stacks: Object.fromEntries(colors.map((c) => [c, 0])),
    discard: [],
    clues: MAX_CLUES,
    errors: 0,
    finalTurns: null, // turni rimasti dopo l'ultima pescata
    over: null, // { reason: 'errors'|'complete'|'deck', score, max }
    log: [],
  };
}

const score = (s) => Object.values(s.stacks).reduce((a, b) => a + b, 0);

function end(s, reason) {
  s.over = { reason, score: score(s), max: s.colors.length * 5 };
}

function takeCard(s, playerId, cardId) {
  const hand = s.hands[playerId];
  const i = hand.findIndex((c) => c.id === cardId);
  if (i < 0) fail('invalid_card', 'carta non valida');
  const [card] = hand.splice(i, 1);
  if (s.deck.length) hand.push(s.deck.shift());
  return card;
}

export function act(s, playerId, action) {
  if (s.over) fail('game_over', 'la partita è finita');
  if (s.order[s.turn] !== playerId) fail('not_your_turn', 'non è il tuo turno');
  const lastRound = s.finalTurns !== null;
  if (action.type === 'clue') {
    if (s.clues < 1) fail('no_clues', 'non ci sono indizi');
    const { targetId, color, rank } = action;
    if (targetId === playerId || !s.order.includes(targetId)) fail('invalid_target', 'giocatore non valido');
    const byColor = color !== undefined;
    if (byColor === (rank !== undefined)) fail('invalid_clue', 'scegli un colore oppure un numero');
    if (byColor ? !s.colors.includes(color) : ![1, 2, 3, 4, 5].includes(rank)) fail('invalid_clue', 'indizio non valido');
    const touched = s.hands[targetId].filter((c) => (byColor ? c.color === color : c.rank === rank));
    if (!touched.length) fail('empty_clue', "l'indizio deve toccare almeno una carta");
    for (const c of touched) {
      if (byColor) c.knownColor = true;
      else c.knownRank = true;
    }
    s.clues -= 1;
    s.log.push({ type: 'clue', by: playerId, targetId, ...(byColor ? { color } : { rank }), cards: touched.map((c) => c.id) });
  } else if (action.type === 'discard') {
    if (s.clues >= MAX_CLUES) fail('clues_full', 'hai già tutti gli indizi: non puoi scartare');
    const card = takeCard(s, playerId, action.cardId);
    s.discard.push({ color: card.color, rank: card.rank });
    s.clues += 1;
    s.log.push({ type: 'discard', by: playerId, color: card.color, rank: card.rank });
  } else if (action.type === 'play') {
    const card = takeCard(s, playerId, action.cardId);
    const ok = s.stacks[card.color] === card.rank - 1;
    if (ok) {
      s.stacks[card.color] = card.rank;
      if (card.rank === 5 && s.clues < MAX_CLUES) s.clues += 1;
    } else {
      s.errors += 1;
      s.discard.push({ color: card.color, rank: card.rank });
    }
    s.log.push({ type: 'play', by: playerId, color: card.color, rank: card.rank, ok });
  } else fail('invalid_action', 'azione sconosciuta');

  if (s.log.length > 30) s.log.splice(0, s.log.length - 30);
  if (s.errors >= MAX_ERRORS) return end(s, 'errors');
  if (score(s) === s.colors.length * 5) return end(s, 'complete');
  // Finito il mazzo, ognuno (chi ha pescato l'ultima compreso) gioca ancora un turno.
  if (lastRound) {
    s.finalTurns -= 1;
    if (s.finalTurns === 0) return end(s, 'deck');
  } else if (!s.deck.length) {
    s.finalTurns = s.order.length;
  }
  s.turn = (s.turn + 1) % s.order.length;
}

/** Vista di un giocatore: delle proprie carte solo ciò che gli è stato detto. */
export function view(s, playerId) {
  const hands = {};
  for (const [id, hand] of Object.entries(s.hands)) {
    hands[id] = hand.map((c) => {
      if (id !== playerId || s.over) return { ...c };
      return { id: c.id, ...(c.knownColor ? { color: c.color } : {}), ...(c.knownRank ? { rank: c.rank } : {}) };
    });
  }
  return {
    order: s.order,
    turn: s.order[s.turn],
    colors: s.colors,
    deckCount: s.deck.length,
    hands,
    stacks: s.stacks,
    discard: s.discard,
    clues: s.clues,
    errors: s.errors,
    finalTurns: s.finalTurns,
    over: s.over,
    log: s.log,
  };
}
