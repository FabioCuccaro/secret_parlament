// Costanti delle regole ufficiali di Secret Hitler (5–10 giocatori).

export const ROLE = Object.freeze({
  LIBERAL: 'liberal',
  FASCIST: 'fascist',
  HITLER: 'hitler',
});

export const PARTY = Object.freeze({
  LIBERAL: 'liberal',
  FASCIST: 'fascist',
});

export const POLICY = Object.freeze({
  LIBERAL: 'liberal',
  FASCIST: 'fascist',
});

export const PHASE = Object.freeze({
  NOMINATION: 'nomination', // il Presidente candidato nomina un Cancelliere
  ELECTION: 'election', // tutti i vivi votano Ja/Nein
  LEGISLATIVE_PRESIDENT: 'legislative_president', // il Presidente scarta 1 di 3 carte
  LEGISLATIVE_CHANCELLOR: 'legislative_chancellor', // il Cancelliere promulga 1 di 2 carte (o propone il veto)
  VETO: 'veto', // il Presidente accetta o rifiuta il veto
  EXECUTIVE_ACTION: 'executive_action', // il Presidente usa il potere presidenziale
  GAME_OVER: 'game_over',
});

export const POWER = Object.freeze({
  INVESTIGATE: 'investigate',
  SPECIAL_ELECTION: 'special_election',
  POLICY_PEEK: 'policy_peek',
  EXECUTION: 'execution',
});

export const ACTION = Object.freeze({
  NOMINATE: 'nominate',
  VOTE: 'vote',
  PRESIDENT_DISCARD: 'presidentDiscard',
  CHANCELLOR_ENACT: 'chancellorEnact',
  PROPOSE_VETO: 'proposeVeto',
  VETO_RESPONSE: 'vetoResponse',
  INVESTIGATE: 'investigate',
  SPECIAL_ELECTION: 'specialElection',
  POLICY_PEEK: 'policyPeek',
  EXECUTE: 'execute',
});

export const WIN_REASON = Object.freeze({
  LIBERAL_POLICIES: 'liberal_policies', // 5 leggi liberali
  HITLER_EXECUTED: 'hitler_executed', // Hitler giustiziato
  FASCIST_POLICIES: 'fascist_policies', // 6 leggi fasciste
  HITLER_ELECTED: 'hitler_elected', // Hitler eletto Cancelliere dopo 3 leggi fasciste
});

export const MIN_PLAYERS = 5;
export const MAX_PLAYERS = 10;

/** Numero di Liberali e di Fascisti (Hitler escluso) per numero di giocatori. */
export const ROLE_COUNTS = Object.freeze({
  5: { liberals: 3, fascists: 1 },
  6: { liberals: 4, fascists: 1 },
  7: { liberals: 4, fascists: 2 },
  8: { liberals: 5, fascists: 2 },
  9: { liberals: 5, fascists: 3 },
  10: { liberals: 6, fascists: 3 },
});

export const DECK_LIBERAL = 6;
export const DECK_FASCIST = 11;

export const LIBERAL_POLICIES_TO_WIN = 5;
export const FASCIST_POLICIES_TO_WIN = 6;
export const HITLER_ZONE = 3; // da 3 leggi fasciste, Hitler eletto Cancelliere = vittoria fascista
export const VETO_UNLOCK = 5; // da 5 leggi fasciste il veto è disponibile
export const ELECTION_TRACKER_LIMIT = 3;
export const TERM_LIMIT_EXCEPTION_ALIVE = 5; // con 5 o meno vivi, solo l'ultimo Cancelliere è ineleggibile

const P = POWER;
const FASCIST_TRACK_5_6 = Object.freeze([null, null, P.POLICY_PEEK, P.EXECUTION, P.EXECUTION]);
const FASCIST_TRACK_7_8 = Object.freeze([null, P.INVESTIGATE, P.SPECIAL_ELECTION, P.EXECUTION, P.EXECUTION]);
const FASCIST_TRACK_9_10 = Object.freeze([P.INVESTIGATE, P.INVESTIGATE, P.SPECIAL_ELECTION, P.EXECUTION, P.EXECUTION]);

/**
 * Poteri presidenziali sul tabellone fascista. L'indice i corrisponde alla
 * (i+1)-esima legge fascista promulgata. La sesta legge è la vittoria.
 */
export const FASCIST_TRACK = Object.freeze({
  5: FASCIST_TRACK_5_6,
  6: FASCIST_TRACK_5_6,
  7: FASCIST_TRACK_7_8,
  8: FASCIST_TRACK_7_8,
  9: FASCIST_TRACK_9_10,
  10: FASCIST_TRACK_9_10,
});
