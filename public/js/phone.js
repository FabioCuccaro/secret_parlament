// Telefono "da solo": schede fisse (Azione, Plancia, Giocatori) e rivelazione
// del voto. Funzioni pure sulla vista di gioco, così si provano con i test.

export const GAME_TABS = [
  { id: 'act', label: 'Azione' },
  { id: 'board', label: 'Plancia' },
  { id: 'people', label: 'Giocatori' },
];

export const isGameTab = (t) => GAME_TABS.some((x) => x.id === t);

/** Posizione nel registro dell'ultima votazione conclusa (finché non c'è una nuova nomina), altrimenti null. */
export function revealIndex(game) {
  const log = game?.log ?? [];
  for (let i = log.length - 1; i >= 0; i--) {
    if (log[i].type === 'nominated') return null;
    if (log[i].type === 'election_result') return i;
  }
  return null;
}

/** Dati per la rivelazione: governo, esito e voti in ordine di turno (solo giocatori che hanno votato). */
export function revealData(game) {
  const i = revealIndex(game);
  if (i === null) return null;
  const e = game.log[i];
  const votes = game.players.filter((p) => p.id in (e.votes ?? {})).map((p) => ({ id: p.id, vote: !!e.votes[p.id] }));
  const ja = votes.filter((v) => v.vote).length;
  return { key: i, presidentId: e.presidentId, nomineeId: e.nomineeId, passed: !!e.passed, votes, ja, nein: votes.length - ja };
}
