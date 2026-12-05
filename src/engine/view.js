// Viste filtrate: cosa può vedere ciascun giocatore. Il server deve inviare ai
// client solo il risultato di getPlayerView / getPublicView, mai lo stato intero.

import { ACTION, FASCIST_TRACK, HITLER_ZONE, PHASE, POWER, ROLE, TERM_LIMIT_EXCEPTION_ALIVE } from './constants.js';
import {
  alivePlayers,
  eligibleChancellors,
  getPlayer,
  isVetoUnlocked,
  partyOf,
  powerTargets,
} from './game.js';

/**
 * Ruoli che `viewer` conosce con certezza (id -> ruolo).
 * - Ognuno conosce il proprio ruolo.
 * - I Fascisti conoscono gli altri Fascisti e Hitler.
 * - Hitler conosce i Fascisti solo con 5–6 giocatori.
 * - A fine partita tutti i ruoli sono rivelati.
 */
export function knownRoles(state, viewerId) {
  const all = Object.fromEntries(state.players.map((p) => [p.id, p.role]));
  if (state.phase === PHASE.GAME_OVER) return all;
  const viewer = getPlayer(state, viewerId);
  if (!viewer) return {};
  const known = { [viewer.id]: viewer.role };
  const hitlerSeesFascists = state.playerCount <= 6;
  if (viewer.role === ROLE.FASCIST || (viewer.role === ROLE.HITLER && hitlerSeesFascists)) {
    for (const p of state.players) {
      if (p.role !== ROLE.LIBERAL) known[p.id] = p.role;
    }
  }
  return known;
}

/** Vista pubblica: nessuna informazione segreta (adatta anche a spettatori). */
export function getPublicView(state) {
  return buildView(state, null);
}

/** Vista del singolo giocatore: pubblica + ciò che quel giocatore può sapere. */
export function getPlayerView(state, playerId) {
  if (!getPlayer(state, playerId)) throw new Error(`giocatore sconosciuto: ${playerId}`);
  return buildView(state, playerId);
}

function buildView(state, viewerId) {
  const viewer = viewerId ? getPlayer(state, viewerId) : null;
  const roles = viewer ? knownRoles(state, viewerId) : state.phase === PHASE.GAME_OVER ? knownRoles(state, null) : {};
  const knowledge = viewer ? structuredClone(state.knowledge[viewerId]) : [];
  const investigatedParty = {};
  for (const k of knowledge) if (k.type === 'investigation') investigatedParty[k.targetId] = k.party;
  const eligible = state.phase === PHASE.NOMINATION ? eligibleChancellors(state) : [];

  const players = state.players.map((p, seat) => ({
    id: p.id,
    seat,
    alive: p.alive,
    isPresident: p.id === state.presidentId,
    isChancellor: p.id === state.chancellorId,
    isNominee: p.id === state.nomineeId,
    termLimited:
      p.id === state.lastElected.chancellorId ||
      (p.id === state.lastElected.presidentId && alivePlayers(state).length > TERM_LIMIT_EXCEPTION_ALIVE),
    hasVoted: state.phase === PHASE.ELECTION ? p.id in state.votes : false,
    investigated: state.investigated.includes(p.id),
    role: roles[p.id] ?? null,
    party: roles[p.id] ? partyOf(roles[p.id]) : investigatedParty[p.id] ?? null,
  }));

  let hand = null;
  if (viewer) {
    if (state.phase === PHASE.LEGISLATIVE_PRESIDENT && viewerId === state.presidentId) hand = [...state.hand];
    if (state.phase === PHASE.LEGISLATIVE_CHANCELLOR && viewerId === state.chancellorId) hand = [...state.hand];
    if (state.phase === PHASE.VETO && (viewerId === state.chancellorId || viewerId === state.presidentId)) {
      hand = [...state.hand];
    }
  }

  return {
    you: viewer
      ? { id: viewer.id, role: viewer.role, party: partyOf(viewer.role), alive: viewer.alive }
      : null,
    playerCount: state.playerCount,
    players,
    phase: state.phase,
    round: state.round,
    presidentId: state.presidentId,
    nomineeId: state.nomineeId,
    chancellorId: state.chancellorId,
    electionTracker: state.electionTracker,
    policies: { ...state.policies },
    fascistTrack: [...FASCIST_TRACK[state.playerCount]],
    hitlerZone: state.policies.fascist >= HITLER_ZONE,
    vetoUnlocked: isVetoUnlocked(state),
    vetoRejected: state.vetoRejected,
    pendingPower: state.pendingPower,
    deckCount: state.deck.length,
    discardCount: state.discard.length,
    handCount: state.hand.length,
    hand,
    knowledge,
    log: structuredClone(state.log),
    winner: state.winner ? { ...state.winner } : null,
    availableActions: viewer ? availableActions(state, viewerId, eligible) : [],
  };
}

/**
 * Azioni che il giocatore può compiere ora, con i parametri ammessi.
 * Utile alla UI per mostrare solo i pulsanti validi.
 */
export function availableActions(state, playerId, eligible = eligibleChancellors(state)) {
  const p = getPlayer(state, playerId);
  if (!p || !p.alive || state.phase === PHASE.GAME_OVER) return [];
  const isPres = playerId === state.presidentId;
  const isChanc = playerId === state.chancellorId;
  const handIdx = state.hand.map((_, i) => i);
  switch (state.phase) {
    case PHASE.NOMINATION:
      return isPres ? [{ type: ACTION.NOMINATE, targets: eligible }] : [];
    case PHASE.ELECTION:
      return [{ type: ACTION.VOTE, hasVoted: playerId in state.votes }];
    case PHASE.LEGISLATIVE_PRESIDENT:
      return isPres ? [{ type: ACTION.PRESIDENT_DISCARD, cardIndexes: handIdx }] : [];
    case PHASE.LEGISLATIVE_CHANCELLOR: {
      if (!isChanc) return [];
      const acts = [{ type: ACTION.CHANCELLOR_ENACT, cardIndexes: handIdx }];
      if (isVetoUnlocked(state) && !state.vetoRejected) acts.push({ type: ACTION.PROPOSE_VETO });
      return acts;
    }
    case PHASE.VETO:
      return isPres ? [{ type: ACTION.VETO_RESPONSE }] : [];
    case PHASE.EXECUTIVE_ACTION: {
      if (!isPres) return [];
      const type = {
        [POWER.INVESTIGATE]: ACTION.INVESTIGATE,
        [POWER.SPECIAL_ELECTION]: ACTION.SPECIAL_ELECTION,
        [POWER.POLICY_PEEK]: ACTION.POLICY_PEEK,
        [POWER.EXECUTION]: ACTION.EXECUTE,
      }[state.pendingPower];
      return state.pendingPower === POWER.POLICY_PEEK ? [{ type }] : [{ type, targets: powerTargets(state) }];
    }
    default:
      return [];
  }
}
