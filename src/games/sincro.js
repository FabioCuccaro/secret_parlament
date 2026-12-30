// Sincro: cooperativo per 2-4 giocatori, in silenzio. Ognuno ha carte numerate
// (1-100) e tutti insieme vanno giocate in ordine crescente, senza turni.

import { fail, shuffle } from './common.js';

export const info = { id: 'sincro', name: 'Sincro', minPlayers: 2, maxPlayers: 4 };

export const LEVELS = Object.freeze({ 2: 12, 3: 10, 4: 8 });
export const MAX_LIVES = 5;
export const MAX_SIGHS = 3;
// Premio per il livello superato.
export const REWARDS = Object.freeze({ 2: 'sigh', 3: 'life', 5: 'sigh', 6: 'life', 8: 'sigh', 9: 'life' });

const DECK = Array.from({ length: 100 }, (_, i) => i + 1);

function deal(s, rand) {
  const deck = shuffle(DECK, rand);
  for (const p of s.order) s.hands[p] = deck.splice(0, s.level).sort((a, b) => a - b);
  s.pile = [];
  s.lost = [];
  s.sigh = [];
}

export function create({ playerIds, rand }) {
  const s = {
    order: [...playerIds],
    level: 1,
    levels: LEVELS[playerIds.length],
    lives: playerIds.length,
    sighs: 1,
    hands: {},
    pile: [], // carte giocate nel livello
    lost: [], // carte bruciate o scartate (scoperte)
    ready: [], // chi è pronto a iniziare il livello
    playing: false, // false: si aspetta che tutti siano pronti
    sigh: [], // chi è d'accordo a usare il sospiro
    last: null, // ultimo evento, per i messaggi a schermo
    over: null, // { won, level }
  };
  deal(s, rand);
  return s;
}

const left = (s) => s.order.reduce((n, p) => n + s.hands[p].length, 0);

/** Se non restano carte, chiude il livello (premio, nuovo giro) o la partita. */
function checkLevel(s, rand) {
  if (s.over || left(s) > 0) return;
  if (s.level >= s.levels) {
    s.over = { won: true, level: s.level };
    return;
  }
  const reward = REWARDS[s.level];
  if (reward === 'life' && s.lives < MAX_LIVES) s.lives += 1;
  if (reward === 'sigh' && s.sighs < MAX_SIGHS) s.sighs += 1;
  s.last = { ...s.last, levelDone: s.level, reward: reward ?? null };
  s.level += 1;
  s.playing = false;
  s.ready = [];
  deal(s, rand);
}

export function act(s, playerId, action, rand) {
  if (s.over) fail('game_over', 'la partita è finita');
  if (!s.order.includes(playerId)) fail('not_playing', 'non partecipi a questa partita');
  const hand = s.hands[playerId];
  if (action.type === 'ready') {
    if (s.playing) fail('not_now', 'il livello è già iniziato');
    if (!s.ready.includes(playerId)) s.ready.push(playerId);
    if (s.ready.length === s.order.length) {
      s.playing = true;
      s.last = null;
    }
    return;
  }
  if (!s.playing) fail('not_now', 'aspettate che tutti siano pronti');
  if (action.type === 'play') {
    // La carta va indicata: un tocco in ritardo non deve giocare quella dopo.
    if (!hand.length || action.card !== hand[0]) fail('invalid_card', 'puoi giocare solo la tua carta più bassa');
    hand.shift();
    s.pile.push(action.card);
    const burned = [];
    for (const p of s.order) {
      while (s.hands[p].length && s.hands[p][0] < action.card) burned.push({ by: p, card: s.hands[p].shift() });
    }
    s.sigh = [];
    s.last = { type: 'play', by: playerId, card: action.card, burned };
    if (burned.length) {
      s.lost.push(...burned.map((b) => b.card));
      s.lives -= 1;
      if (s.lives <= 0) {
        s.over = { won: false, level: s.level };
        return;
      }
    }
  } else if (action.type === 'sigh') {
    if (s.sighs < 1) fail('no_sighs', 'non avete sospiri');
    if (!s.sigh.includes(playerId)) s.sigh.push(playerId);
    // Serve il sì di tutti quelli che hanno ancora carte.
    if (!s.order.every((p) => !s.hands[p].length || s.sigh.includes(p))) return;
    s.sighs -= 1;
    s.sigh = [];
    const dropped = s.order.filter((p) => s.hands[p].length).map((p) => ({ by: p, card: s.hands[p].shift() }));
    s.lost.push(...dropped.map((d) => d.card));
    s.last = { type: 'sigh', dropped };
  } else if (action.type === 'sighCancel') {
    s.sigh = [];
    return;
  } else fail('invalid_action', 'azione sconosciuta');
  checkLevel(s, rand);
}

export function view(s, playerId) {
  return {
    order: s.order,
    level: s.level,
    levels: s.levels,
    lives: s.lives,
    sighs: s.sighs,
    hand: s.hands[playerId] ?? [],
    counts: Object.fromEntries(s.order.map((p) => [p, s.hands[p].length])),
    top: s.pile.at(-1) ?? null,
    lost: s.lost,
    ready: s.ready,
    playing: s.playing,
    sigh: s.sigh,
    last: s.last,
    over: s.over,
  };
}
