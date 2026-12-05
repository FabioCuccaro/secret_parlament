import { applyAction, createGame, ACTION, PHASE } from '../src/engine/index.js';

export const ids = (n) => Array.from({ length: n }, (_, i) => `p${i}`);

/**
 * Crea una partita con ruoli e mazzo controllati.
 * roles: array di 'liberal' | 'fascist' | 'hitler' per posto.
 * deck: carte dall'alto verso il basso ('L'/'F' ammessi).
 */
export function setup(n, { roles, deck, president = 'p0', seed = 1 } = {}) {
  const s = createGame({ playerIds: ids(n), seed, firstPresidentId: president });
  if (roles) s.players.forEach((p, i) => (p.role = roles[i]));
  if (deck) {
    s.deck = deck.map((c) => (c === 'L' ? 'liberal' : c === 'F' ? 'fascist' : c));
    s.discard = [];
  }
  return s;
}

/** Ruoli standard: p0 Hitler, poi i fascisti, poi i liberali. */
export function defaultRoles(n) {
  const fasc = { 5: 1, 6: 1, 7: 2, 8: 2, 9: 3, 10: 3 }[n];
  return ['hitler', ...Array(fasc).fill('fascist'), ...Array(n - 1 - fasc).fill('liberal')];
}

export function act(s, type, playerId, extra = {}) {
  return applyAction(s, { type, playerId, ...extra });
}

/** Il Presidente nomina e tutti votano (yes = Ja per tutti, oppure mappa id->voto). */
export function elect(s, chancellorId, yes = true) {
  s = act(s, ACTION.NOMINATE, s.presidentId, { targetId: chancellorId });
  for (const p of s.players.filter((x) => x.alive)) {
    const v = typeof yes === 'boolean' ? yes : yes[p.id] ?? true;
    s = act(s, ACTION.VOTE, p.id, { vote: v });
  }
  return s;
}

export function failElection(s) {
  const chanc = eligibleFirst(s);
  return elect(s, chanc, false);
}

export function eligibleFirst(s) {
  const last = s.lastElected;
  const alive = s.players.filter((p) => p.alive).length;
  return s.players.find(
    (p) =>
      p.alive &&
      p.id !== s.presidentId &&
      p.id !== last.chancellorId &&
      !(p.id === last.presidentId && alive > 5),
  ).id;
}

/** Sessione legislativa: il Presidente scarta la carta di indice d, il Cancelliere promulga quella di indice e. */
export function legislate(s, d = 0, e = 0) {
  s = act(s, ACTION.PRESIDENT_DISCARD, s.presidentId, { cardIndex: d });
  return act(s, ACTION.CHANCELLOR_ENACT, s.chancellorId, { cardIndex: e });
}

/** Promulga una legge del tipo voluto: mette 3 carte di quel tipo in cima e governa. */
export function enact(s, policy, chancellorId) {
  const c = policy === 'L' || policy === 'liberal' ? 'liberal' : 'fascist';
  s = stackDeck(s, [c, c, c]);
  s = elect(s, chancellorId ?? eligibleFirst(s));
  if (s.phase !== PHASE.LEGISLATIVE_PRESIDENT) return s;
  return legislate(s);
}

export function totalCards(s) {
  return s.deck.length + s.discard.length + s.hand.length + s.policies.liberal + s.policies.fascist;
}

/** Mette le carte richieste in cima al mazzo prendendole dal mazzo o dagli scarti (17 carte totali invariate). */
export function stackDeck(s, cards) {
  s = structuredClone(s);
  const top = [];
  for (const c of cards) {
    let i = s.deck.indexOf(c);
    if (i >= 0) s.deck.splice(i, 1);
    else {
      i = s.discard.indexOf(c);
      if (i < 0) throw new Error(`nessuna carta ${c} disponibile`);
      s.discard.splice(i, 1);
    }
    top.push(c);
  }
  s.deck = [...top, ...s.deck];
  // se il mazzo supera le carte disponibili non succede: abbiamo solo spostato carte
  return s;
}
