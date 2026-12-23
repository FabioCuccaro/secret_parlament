// Replay di una partita finita. Il motore è deterministico: a partire da seme,
// giocatori e regola della casa, rigiocando le stesse azioni si ottengono gli
// stessi stati. Qui si ricostruisce ogni passo con i ruoli scoperti.
//
// ATTENZIONE: i fotogrammi contengono segreti (ruoli, carte in mano, voti).
// Vanno prodotti e inviati solo quando la partita è finita.

import { PHASE } from './constants.js';
import { applyAction, createGame } from './game.js';
import { getPublicView } from './view.js';

/** Ciò che serve per rigiocare la partita (resta sul server, mai nelle viste normali). */
export function makeRecord({ playerIds, seed, sameParty }) {
  return { playerIds: [...playerIds], seed, sameParty: sameParty ? [...sameParty] : null, actions: [] };
}

function frameOf(state, action) {
  const view = getPublicView(state);
  const { log, availableActions, knowledge, you, ...rest } = view;
  const secretByPlayer = new Map(state.players.map((p) => [p.id, p.role]));
  const frame = {
    ...rest,
    players: view.players.map((p) => ({ ...p, role: secretByPlayer.get(p.id), party: p.party ?? null })),
    logLen: state.log.length,
    action: action ? { ...action } : null,
    hand: [...state.hand],
    votes: state.phase === PHASE.ELECTION ? { ...state.votes } : null,
  };
  if (action) {
    const last = state.knowledge[action.playerId]?.at(-1);
    if (last && ['policy_peek', 'investigation'].includes(last.type) && ['policyPeek', 'investigate'].includes(action.type)) {
      frame.revealed = structuredClone(last);
    }
  }
  return frame;
}

/**
 * Rigioca la partita registrata.
 * @returns {{ playerIds: string[], frames: object[], log: object[], winner: object|null }}
 *   frames[0] è lo stato iniziale, frames[i] quello dopo l'i-esima azione.
 */
export function buildReplay(record) {
  let state = createGame({ playerIds: record.playerIds, seed: record.seed, sameParty: record.sameParty ?? undefined });
  const frames = [frameOf(state, null)];
  for (const action of record.actions) {
    state = applyAction(state, action);
    frames.push(frameOf(state, action));
  }
  return { playerIds: [...record.playerIds], frames, log: state.log, winner: state.winner };
}
