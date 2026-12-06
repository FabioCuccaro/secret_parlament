// Motore delle regole: funzioni pure. applyAction(stato, azione) restituisce un
// nuovo stato senza modificare quello ricevuto. Lo stato è JSON serializzabile
// e contiene informazioni segrete: non va mai inviato così com'è ai client
// (usare getPlayerView in view.js).

import {
  ACTION,
  DECK_FASCIST,
  DECK_LIBERAL,
  ELECTION_TRACKER_LIMIT,
  FASCIST_POLICIES_TO_WIN,
  FASCIST_TRACK,
  HITLER_ZONE,
  LIBERAL_POLICIES_TO_WIN,
  MAX_PLAYERS,
  MIN_PLAYERS,
  PARTY,
  PHASE,
  POLICY,
  POWER,
  ROLE,
  ROLE_COUNTS,
  TERM_LIMIT_EXCEPTION_ALIVE,
  VETO_UNLOCK,
  WIN_REASON,
} from './constants.js';
import { normalizeSeed, randomInt, shuffle } from './rng.js';

export const STATE_VERSION = 1;

/** Errore per un'azione non consentita dalle regole. `code` è stabile e traducibile. */
export class RuleError extends Error {
  constructor(code, message) {
    super(message ?? code);
    this.name = 'RuleError';
    this.code = code;
  }
}

function fail(code, message) {
  throw new RuleError(code, message);
}

export function partyOf(role) {
  return role === ROLE.LIBERAL ? PARTY.LIBERAL : PARTY.FASCIST;
}

/**
 * Crea una nuova partita.
 * @param {object} opts
 * @param {string[]} opts.playerIds id dei giocatori nell'ordine dei posti al tavolo (5–10).
 * @param {number|string} [opts.seed] seme per ruoli, mazzo e primo Presidente.
 * @param {string} [opts.firstPresidentId] se omesso, il primo Presidente è casuale.
 * @param {string[]} [opts.sameParty] regola della casa: due giocatori che finiscono nello stesso
 *   partito (la fazione resta casuale; i conteggi ufficiali dei ruoli sono rispettati).
 */
export function createGame({ playerIds, seed = Date.now(), firstPresidentId, sameParty } = {}) {
  if (!Array.isArray(playerIds)) fail('invalid_players', 'playerIds deve essere un array');
  const n = playerIds.length;
  if (n < MIN_PLAYERS || n > MAX_PLAYERS) {
    fail('invalid_player_count', `servono da ${MIN_PLAYERS} a ${MAX_PLAYERS} giocatori`);
  }
  if (playerIds.some((id) => typeof id !== 'string' || id.length === 0)) {
    fail('invalid_players', 'ogni id giocatore deve essere una stringa non vuota');
  }
  if (new Set(playerIds).size !== n) fail('duplicate_players', 'id giocatore duplicati');
  if (
    sameParty != null &&
    !(Array.isArray(sameParty) && sameParty.length === 2 && sameParty[0] !== sameParty[1] && sameParty.every((id) => playerIds.includes(id)))
  ) {
    fail('invalid_same_party', 'sameParty deve indicare due giocatori diversi della partita');
  }

  const state = {
    version: STATE_VERSION,
    rng: normalizeSeed(seed),
    playerCount: n,
    players: [],
    phase: PHASE.NOMINATION,
    round: 1,
    presidentId: null,
    nomineeId: null,
    chancellorId: null,
    rotationIndex: 0,
    lastElected: { presidentId: null, chancellorId: null },
    votes: {},
    electionTracker: 0,
    policies: { liberal: 0, fascist: 0 },
    deck: [],
    discard: [],
    hand: [],
    vetoRejected: false,
    pendingPower: null,
    investigated: [],
    knowledge: {},
    log: [],
    winner: null,
  };

  const { liberals, fascists } = ROLE_COUNTS[n];
  const roles = shuffle(state, [
    ROLE.HITLER,
    ...Array(fascists).fill(ROLE.FASCIST),
    ...Array(liberals).fill(ROLE.LIBERAL),
  ]);
  if (sameParty) {
    const [a, b] = sameParty.map((id) => playerIds.indexOf(id));
    if (partyOf(roles[a]) !== partyOf(roles[b])) {
      // Scambia il ruolo di b con quello di un terzo giocatore del partito di a:
      // esiste sempre (almeno 2 Fascisti incl. Hitler, almeno 3 Liberali).
      const c = roles.findIndex((r, i) => i !== a && i !== b && partyOf(r) === partyOf(roles[a]));
      [roles[b], roles[c]] = [roles[c], roles[b]];
    }
  }
  state.players = playerIds.map((id, i) => ({ id, role: roles[i], alive: true }));
  for (const id of playerIds) state.knowledge[id] = [];

  state.deck = shuffle(state, [
    ...Array(DECK_LIBERAL).fill(POLICY.LIBERAL),
    ...Array(DECK_FASCIST).fill(POLICY.FASCIST),
  ]);

  let first;
  if (firstPresidentId !== undefined) {
    first = playerIds.indexOf(firstPresidentId);
    if (first < 0) fail('unknown_player', 'firstPresidentId non è un giocatore');
  } else {
    first = randomInt(state, n);
  }
  state.rotationIndex = first;
  state.presidentId = playerIds[first];
  pushLog(state, { type: 'game_started', playerCount: n, presidentId: state.presidentId });
  pushLog(state, { type: 'round_started', round: 1, presidentId: state.presidentId, special: false });
  return state;
}

// ---------------------------------------------------------------------------
// Helper di lettura (puri)
// ---------------------------------------------------------------------------

export function getPlayer(state, id) {
  return state.players.find((p) => p.id === id) ?? null;
}

export function alivePlayers(state) {
  return state.players.filter((p) => p.alive);
}

/** Il potere presidenziale associato alla n-esima legge fascista (1-based) per questa partita. */
export function powerForFascistPolicy(playerCount, fascistCount) {
  return FASCIST_TRACK[playerCount][fascistCount - 1] ?? null;
}

export function isVetoUnlocked(state) {
  return state.policies.fascist >= VETO_UNLOCK;
}

/** Id dei giocatori che il Presidente candidato può nominare Cancelliere. */
export function eligibleChancellors(state) {
  const aliveCount = alivePlayers(state).length;
  const { presidentId: lastP, chancellorId: lastC } = state.lastElected;
  return state.players
    .filter((p) => {
      if (!p.alive || p.id === state.presidentId) return false;
      if (p.id === lastC) return false;
      if (p.id === lastP && aliveCount > TERM_LIMIT_EXCEPTION_ALIVE) return false;
      return true;
    })
    .map((p) => p.id);
}

/** Bersagli validi per il potere presidenziale in sospeso. */
export function powerTargets(state) {
  if (state.phase !== PHASE.EXECUTIVE_ACTION) return [];
  const others = state.players.filter((p) => p.alive && p.id !== state.presidentId).map((p) => p.id);
  switch (state.pendingPower) {
    case POWER.INVESTIGATE:
      return others.filter((id) => !state.investigated.includes(id));
    case POWER.SPECIAL_ELECTION:
    case POWER.EXECUTION:
      return others;
    default:
      return [];
  }
}

// ---------------------------------------------------------------------------
// Azioni
// ---------------------------------------------------------------------------

/**
 * Applica un'azione e restituisce il nuovo stato. Lancia RuleError se l'azione
 * non è consentita. Lo stato passato non viene modificato.
 * @param {object} state
 * @param {{type: string, playerId: string} & object} action
 */
export function applyAction(state, action) {
  if (!action || typeof action !== 'object') fail('invalid_action', 'azione mancante');
  if (state.phase === PHASE.GAME_OVER) fail('game_over', 'la partita è finita');
  const actor = getPlayer(state, action.playerId);
  if (!actor) fail('unknown_player', 'giocatore sconosciuto');
  if (!actor.alive) fail('player_dead', 'i giocatori giustiziati non possono agire');

  const s = structuredClone(state);
  const handler = HANDLERS[action.type];
  if (!handler) fail('invalid_action', `azione sconosciuta: ${action.type}`);
  handler(s, action);
  return s;
}

const HANDLERS = {
  [ACTION.NOMINATE](s, { playerId, targetId }) {
    requirePhase(s, PHASE.NOMINATION);
    requirePresident(s, playerId);
    if (!eligibleChancellors(s).includes(targetId)) {
      fail('ineligible_chancellor', 'questo giocatore non può essere nominato Cancelliere');
    }
    s.nomineeId = targetId;
    s.votes = {};
    s.phase = PHASE.ELECTION;
    pushLog(s, { type: 'nominated', presidentId: s.presidentId, nomineeId: targetId });
  },

  [ACTION.VOTE](s, { playerId, vote }) {
    requirePhase(s, PHASE.ELECTION);
    if (typeof vote !== 'boolean') fail('invalid_vote', 'il voto deve essere true (Ja) o false (Nein)');
    // Il voto può essere cambiato finché non hanno votato tutti.
    s.votes[playerId] = vote;
    const alive = alivePlayers(s);
    if (alive.every((p) => p.id in s.votes)) resolveElection(s);
  },

  [ACTION.PRESIDENT_DISCARD](s, { playerId, cardIndex }) {
    requirePhase(s, PHASE.LEGISLATIVE_PRESIDENT);
    requirePresident(s, playerId);
    requireCardIndex(s, cardIndex);
    const [discarded] = s.hand.splice(cardIndex, 1);
    s.discard.push(discarded);
    addKnowledge(s, playerId, { type: 'president_discarded', round: s.round, card: discarded, passed: [...s.hand] });
    addKnowledge(s, s.chancellorId, { type: 'chancellor_received', round: s.round, cards: [...s.hand] });
    s.phase = PHASE.LEGISLATIVE_CHANCELLOR;
    pushLog(s, { type: 'president_discarded' });
  },

  [ACTION.CHANCELLOR_ENACT](s, { playerId, cardIndex }) {
    requirePhase(s, PHASE.LEGISLATIVE_CHANCELLOR);
    requireChancellor(s, playerId);
    requireCardIndex(s, cardIndex);
    const [enacted] = s.hand.splice(cardIndex, 1);
    s.discard.push(...s.hand);
    addKnowledge(s, playerId, { type: 'chancellor_enacted', round: s.round, card: enacted, discarded: s.hand[0] });
    s.hand = [];
    enactPolicy(s, enacted, { chaos: false });
  },

  [ACTION.PROPOSE_VETO](s, { playerId }) {
    requirePhase(s, PHASE.LEGISLATIVE_CHANCELLOR);
    requireChancellor(s, playerId);
    if (!isVetoUnlocked(s)) fail('veto_locked', 'il veto si sblocca con 5 leggi fasciste');
    if (s.vetoRejected) fail('veto_already_rejected', 'il Presidente ha già rifiutato il veto');
    s.phase = PHASE.VETO;
    pushLog(s, { type: 'veto_proposed', chancellorId: playerId });
  },

  [ACTION.VETO_RESPONSE](s, { playerId, accept }) {
    requirePhase(s, PHASE.VETO);
    requirePresident(s, playerId);
    if (typeof accept !== 'boolean') fail('invalid_veto_response', 'accept deve essere true o false');
    if (!accept) {
      s.vetoRejected = true;
      s.phase = PHASE.LEGISLATIVE_CHANCELLOR;
      pushLog(s, { type: 'veto_rejected', presidentId: playerId });
      return;
    }
    s.discard.push(...s.hand);
    s.hand = [];
    pushLog(s, { type: 'veto_accepted', presidentId: playerId });
    advanceElectionTracker(s);
    if (s.phase === PHASE.GAME_OVER) return;
    reshuffleIfNeeded(s);
    startNextRound(s);
  },

  [ACTION.INVESTIGATE](s, { playerId, targetId }) {
    requirePower(s, playerId, POWER.INVESTIGATE);
    requireTarget(s, targetId);
    const target = getPlayer(s, targetId);
    const party = partyOf(target.role);
    s.investigated.push(targetId);
    addKnowledge(s, playerId, { type: 'investigation', round: s.round, targetId, party });
    pushLog(s, { type: 'investigated', presidentId: playerId, targetId });
    finishPower(s);
  },

  [ACTION.SPECIAL_ELECTION](s, { playerId, targetId }) {
    requirePower(s, playerId, POWER.SPECIAL_ELECTION);
    requireTarget(s, targetId);
    pushLog(s, { type: 'special_election', presidentId: playerId, targetId });
    s.pendingPower = null;
    startNextRound(s, targetId);
  },

  [ACTION.POLICY_PEEK](s, { playerId }) {
    requirePower(s, playerId, POWER.POLICY_PEEK);
    addKnowledge(s, playerId, { type: 'policy_peek', round: s.round, cards: s.deck.slice(0, 3) });
    pushLog(s, { type: 'policy_peek', presidentId: playerId });
    finishPower(s);
  },

  [ACTION.EXECUTE](s, { playerId, targetId }) {
    requirePower(s, playerId, POWER.EXECUTION);
    requireTarget(s, targetId);
    const target = getPlayer(s, targetId);
    target.alive = false;
    pushLog(s, { type: 'executed', presidentId: playerId, targetId });
    if (target.role === ROLE.HITLER) {
      endGame(s, PARTY.LIBERAL, WIN_REASON.HITLER_EXECUTED);
      return;
    }
    finishPower(s);
  },
};

// ---------------------------------------------------------------------------
// Logica interna (opera su una copia dello stato)
// ---------------------------------------------------------------------------

function resolveElection(s) {
  const alive = alivePlayers(s);
  const ja = alive.filter((p) => s.votes[p.id]).length;
  const passed = ja > alive.length / 2;
  const votes = Object.fromEntries(alive.map((p) => [p.id, s.votes[p.id]]));
  pushLog(s, { type: 'election_result', presidentId: s.presidentId, nomineeId: s.nomineeId, votes, passed });
  s.votes = {};

  if (!passed) {
    s.nomineeId = null;
    advanceElectionTracker(s);
    if (s.phase === PHASE.GAME_OVER) return;
    startNextRound(s);
    return;
  }

  s.chancellorId = s.nomineeId;
  s.nomineeId = null;
  s.lastElected = { presidentId: s.presidentId, chancellorId: s.chancellorId };

  if (s.policies.fascist >= HITLER_ZONE && getPlayer(s, s.chancellorId).role === ROLE.HITLER) {
    endGame(s, PARTY.FASCIST, WIN_REASON.HITLER_ELECTED);
    return;
  }

  reshuffleIfNeeded(s);
  s.hand = s.deck.splice(0, 3);
  s.vetoRejected = false;
  addKnowledge(s, s.presidentId, { type: 'president_drew', round: s.round, cards: [...s.hand] });
  s.phase = PHASE.LEGISLATIVE_PRESIDENT;
}

function advanceElectionTracker(s) {
  s.electionTracker += 1;
  if (s.electionTracker < ELECTION_TRACKER_LIMIT) return;
  // Caos: si promulga la prima carta del mazzo, ignorando eventuali poteri.
  reshuffleIfNeeded(s);
  const policy = s.deck.shift();
  pushLog(s, { type: 'chaos', policy });
  s.lastElected = { presidentId: null, chancellorId: null };
  enactPolicy(s, policy, { chaos: true });
}

/**
 * Promulga una legge. Con chaos=true i poteri sono ignorati e il chiamante
 * gestisce il turno successivo.
 */
function enactPolicy(s, policy, { chaos }) {
  s.policies[policy] += 1;
  s.electionTracker = 0;
  if (!chaos) {
    pushLog(s, { type: 'policy_enacted', policy, presidentId: s.presidentId, chancellorId: s.chancellorId });
  }

  if (s.policies.liberal >= LIBERAL_POLICIES_TO_WIN) {
    endGame(s, PARTY.LIBERAL, WIN_REASON.LIBERAL_POLICIES);
    return;
  }
  if (s.policies.fascist >= FASCIST_POLICIES_TO_WIN) {
    endGame(s, PARTY.FASCIST, WIN_REASON.FASCIST_POLICIES);
    return;
  }

  reshuffleIfNeeded(s);
  if (chaos) return;

  const power = policy === POLICY.FASCIST ? powerForFascistPolicy(s.playerCount, s.policies.fascist) : null;
  if (power) {
    s.pendingPower = power;
    s.phase = PHASE.EXECUTIVE_ACTION;
    pushLog(s, { type: 'power_granted', power, presidentId: s.presidentId });
    return;
  }
  startNextRound(s);
}

function finishPower(s) {
  s.pendingPower = null;
  startNextRound(s);
}

/** Se il mazzo ha meno di 3 carte, rimescola gli scarti insieme alle carte rimaste. */
function reshuffleIfNeeded(s) {
  if (s.deck.length >= 3) return;
  s.deck = shuffle(s, [...s.deck, ...s.discard]);
  s.discard = [];
  pushLog(s, { type: 'deck_reshuffled', deckCount: s.deck.length });
}

function nextAliveIndex(s, fromIndex) {
  const n = s.players.length;
  for (let k = 1; k <= n; k++) {
    const i = (fromIndex + k) % n;
    if (s.players[i].alive) return i;
  }
  return fromIndex;
}

/**
 * Passa al turno successivo. Con specialPresidentId (Elezione Speciale) la
 * rotazione normale resta ferma e ripartirà dal Presidente che l'ha indetta.
 */
function startNextRound(s, specialPresidentId) {
  if (specialPresidentId) {
    s.presidentId = specialPresidentId;
  } else {
    s.rotationIndex = nextAliveIndex(s, s.rotationIndex);
    s.presidentId = s.players[s.rotationIndex].id;
  }
  s.round += 1;
  s.nomineeId = null;
  s.chancellorId = null;
  s.votes = {};
  s.hand = [];
  s.vetoRejected = false;
  s.pendingPower = null;
  s.phase = PHASE.NOMINATION;
  pushLog(s, { type: 'round_started', round: s.round, presidentId: s.presidentId, special: !!specialPresidentId });
}

function endGame(s, party, reason) {
  s.phase = PHASE.GAME_OVER;
  s.winner = { party, reason };
  s.pendingPower = null;
  s.votes = {};
  pushLog(s, {
    type: 'game_over',
    winner: party,
    reason,
    roles: Object.fromEntries(s.players.map((p) => [p.id, p.role])),
  });
}

function pushLog(s, entry) {
  s.log.push({ seq: s.log.length + 1, round: s.round, ...entry });
}

function addKnowledge(s, playerId, entry) {
  s.knowledge[playerId].push(entry);
}

function requirePhase(s, phase) {
  if (s.phase !== phase) fail('wrong_phase', `azione non consentita nella fase ${s.phase}`);
}

function requirePresident(s, playerId) {
  if (s.presidentId !== playerId) fail('not_president', 'solo il Presidente può farlo');
}

function requireChancellor(s, playerId) {
  if (s.chancellorId !== playerId) fail('not_chancellor', 'solo il Cancelliere può farlo');
}

function requireCardIndex(s, cardIndex) {
  if (!Number.isInteger(cardIndex) || cardIndex < 0 || cardIndex >= s.hand.length) {
    fail('invalid_card', 'carta non valida');
  }
}

function requirePower(s, playerId, power) {
  requirePhase(s, PHASE.EXECUTIVE_ACTION);
  requirePresident(s, playerId);
  if (s.pendingPower !== power) fail('wrong_power', `il potere disponibile è ${s.pendingPower}`);
}

function requireTarget(s, targetId) {
  if (!powerTargets(s).includes(targetId)) fail('invalid_target', 'bersaglio non valido');
}
