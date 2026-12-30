// Testi italiani dell'interfaccia. Il server e il motore usano codici stabili in
// inglese: qui diventano frasi per i giocatori.

export const ROLE_NAME = { liberal: 'Liberale', fascist: 'Fascista', hitler: 'Hitler' };
export const PARTY_NAME = { liberal: 'Partito liberale', fascist: 'Partito fascista' };
export const PARTY_PLURAL = { liberal: 'Liberali', fascist: 'Fascisti' };
export const POLICY_NAME = { liberal: 'Liberale', fascist: 'Fascista' };

export const POWER_NAME = {
  investigate: 'Indagine',
  special_election: 'Elezione speciale',
  policy_peek: 'Anteprima',
  execution: 'Esecuzione',
};

// Etichette corte per le caselle del tabellone (spazio stretto sul telefono).
export const POWER_SHORT = {
  investigate: 'Indagine',
  special_election: 'Elezione',
  policy_peek: 'Anteprima',
  execution: 'Esecuz.',
};

// Frase sul tavolo, dentro la casella del potere.
export const POWER_TEXT = {
  investigate: 'Il Presidente indaga sul partito di un giocatore',
  special_election: 'Il Presidente sceglie il prossimo candidato Presidente',
  policy_peek: 'Il Presidente guarda le prime 3 carte del mazzo',
  execution: 'Il Presidente giustizia un giocatore',
};

const FASCISTS = { 5: 1, 6: 1, 7: 2, 8: 2, 9: 3, 10: 3 };
export const PLAYER_RULE = Object.fromEntries(
  Object.entries(FASCISTS).map(([n, f]) => [
    n,
    `${n} giocatori · ${f} ${f === 1 ? 'Fascista' : 'Fascisti'} + Hitler · Hitler ${n <= 6 ? 'conosce' : 'non conosce'} i Fascisti`,
  ]),
);

export const POWER_HELP = {
  investigate: 'Scegli un giocatore: vedrai solo il suo partito, non il ruolo.',
  special_election: 'Scegli chi sarà il prossimo Presidente candidato. Poi il turno riprende dalla tua sinistra.',
  policy_peek: 'Guardi in segreto le prime 3 carte del mazzo, senza cambiarne l’ordine.',
  execution: 'Scegli un giocatore da giustiziare. Se è Hitler, vincono i Liberali.',
};

export const WIN_REASON = {
  liberal_policies: '5 leggi liberali promulgate.',
  hitler_executed: 'Hitler è stato giustiziato.',
  fascist_policies: '6 leggi fasciste promulgate.',
  hitler_elected: 'Hitler è stato eletto Cancelliere dopo la terza legge fascista.',
};

export const GOAL = {
  liberal: 'Vinci con 5 leggi liberali, oppure giustiziando Hitler.',
  fascist: 'Vinci con 6 leggi fasciste, oppure se Hitler viene eletto Cancelliere dopo la terza legge fascista.',
  hitler: 'Sei il capo dei Fascisti. Vinci con 6 leggi fasciste, oppure se vieni eletto Cancelliere dopo la terza legge fascista. Non farti scoprire.',
};

const ERRORS = {
  // server
  invalid_game: 'Gioco sconosciuto.',
  wrong_credentials: 'Codice stanza o password errati.',
  invalid_name: 'Il nome deve avere da 1 a 20 caratteri.',
  invalid_password: 'La password deve avere almeno 3 caratteri.',
  invalid_code: 'Il codice stanza è di 4 lettere.',
  invalid_session: 'Sessione scaduta: rientra con codice e password.',
  invalid_target: 'Giocatore non valido.',
  invalid_same_party: 'Scegli due giocatori diversi.',
  invalid_action: 'Azione non valida.',
  create_forbidden: 'Password per creare stanze errata.',
  too_many_rooms: 'Troppe stanze aperte, riprova più tardi.',
  game_in_progress: 'La partita è già iniziata.',
  not_ready: 'Non tutti i giocatori sono ancora pronti.',
  no_setup: 'Non è il momento di confermare i ruoli.',
  not_confirmed: 'Non tutti hanno ancora confermato il ruolo.',
  invalid_emblem: 'Simbolo non valido.',
  emblem_taken: 'Quel simbolo è già stato scelto da un altro giocatore.',
  name_taken: 'Questo nome è già usato da un giocatore connesso.',
  room_full: 'La stanza è piena (massimo 10).',
  not_in_room: 'Non sei in una stanza.',
  replay_unavailable: 'Il replay è disponibile solo a partita finita.',
  not_absent: 'Il giocatore non è offline da abbastanza tempo.',
  not_waiting: 'Ora non si aspetta una mossa da questo giocatore.',
  cannot_force: 'Questa mossa non si può decidere a caso: aspetta il giocatore o torna alla sala d’attesa.',
  not_host: 'Solo l’host può farlo.',
  invalid_player_count: 'Servono da 5 a 10 giocatori.',
  no_game: 'Nessuna partita in corso.',
  not_playing: 'Non partecipi a questa partita.',
  debug_disabled: 'Modalità di prova non attiva.',
  unknown_message: 'Richiesta non riconosciuta.',
  too_many_attempts: 'Troppi tentativi sbagliati: riprova tra qualche minuto.',
  too_many_tables: 'Ci sono già troppi schermi tavolo collegati.',
  already_in_room: 'Questa scheda è già in una stanza.',
  internal_error: 'Errore del server. Riprova.',
  bad_json: 'Messaggio non valido.',
  bad_message: 'Messaggio non valido.',
  offline: 'Non sei connesso, riprovo…',
  // motore delle regole
  wrong_phase: 'Non è il momento per questa azione.',
  not_president: 'Solo il Presidente può farlo.',
  not_chancellor: 'Solo il Cancelliere può farlo.',
  invalid_card: 'Carta non valida.',
  wrong_power: 'Questo potere non è disponibile ora.',
  ineligible_chancellor: 'Questo giocatore non può essere nominato Cancelliere.',
  invalid_vote: 'Voto non valido.',
  veto_locked: 'Il veto si sblocca con 5 leggi fasciste.',
  veto_already_rejected: 'Il Presidente ha già rifiutato il veto.',
  invalid_veto_response: 'Risposta al veto non valida.',
  player_dead: 'I giocatori giustiziati non possono agire.',
  game_over: 'La partita è finita.',
  unknown_player: 'Giocatore sconosciuto.',
  invalid_players: 'Elenco giocatori non valido.',
  duplicate_players: 'Giocatori duplicati.',
};

export function errorText(code, fallback) {
  return ERRORS[code] ?? fallback ?? `Errore (${code}).`;
}

const ordinal = (n) => `${n}ª`;

/** Una riga della cronologia pubblica, in italiano. `nameOf(id)` dà il nome. */
export function logText(e, nameOf) {
  const n = (id) => nameOf(id);
  switch (e.type) {
    case 'game_started':
      return `Partita iniziata con ${e.playerCount} giocatori.`;
    case 'round_started':
      return e.special ? `Elezione speciale: Presidente candidato ${n(e.presidentId)}.` : `Presidente candidato: ${n(e.presidentId)}.`;
    case 'nominated':
      return `${n(e.presidentId)} propone ${n(e.nomineeId)} come Cancelliere.`;
    case 'election_result': {
      const v = Object.values(e.votes);
      const ja = v.filter(Boolean).length;
      return `Votazione: Ja ${ja} · Nein ${v.length - ja}. ${e.passed ? 'Governo eletto.' : 'Governo bocciato.'}`;
    }
    case 'president_discarded':
      return 'Il Presidente ha scartato una carta e passato le altre due.';
    case 'policy_enacted':
      return `Promulgata una legge ${e.policy === 'liberal' ? 'liberale' : 'fascista'}.`;
    case 'chaos':
      return `Tre governi falliti: caos! Promulgata la prima legge del mazzo (${e.policy === 'liberal' ? 'liberale' : 'fascista'}).`;
    case 'power_granted':
      return `Potere presidenziale per ${n(e.presidentId)}: ${POWER_NAME[e.power]}.`;
    case 'investigated':
      return `${n(e.presidentId)} indaga su ${n(e.targetId)}.`;
    case 'special_election':
      return `${n(e.presidentId)} indice un’elezione speciale: tocca a ${n(e.targetId)}.`;
    case 'policy_peek':
      return `${n(e.presidentId)} guarda le prime 3 carte del mazzo.`;
    case 'executed':
      return `${n(e.presidentId)} giustizia ${n(e.targetId)}.`;
    case 'veto_proposed':
      return `Il Cancelliere ${n(e.chancellorId)} propone il veto.`;
    case 'veto_accepted':
      return `${n(e.presidentId)} accetta il veto: carte scartate, un governo fallito in più.`;
    case 'veto_rejected':
      return `${n(e.presidentId)} rifiuta il veto: il Cancelliere deve promulgare.`;
    case 'deck_reshuffled':
      return `Mazzo rimescolato con gli scarti (${e.deckCount} carte).`;
    case 'game_over':
      return `Vincono i ${PARTY_PLURAL[e.winner]}: ${WIN_REASON[e.reason]}`;
    default:
      return e.type;
  }
}

/** Cronologia senza le righe poco interessanti, dalla più recente. */
export function visibleLog(log) {
  return (log ?? []).filter((e) => e.type !== 'game_started').slice().reverse();
}

/** Ciò che il giocatore sa in privato (carte viste, indagini), in italiano. */
export function knowledgeText(k, nameOf) {
  const cards = (list) => list.map((c) => POLICY_NAME[c]).join(', ');
  switch (k.type) {
    case 'president_drew':
      return `Hai pescato: ${cards(k.cards)}.`;
    case 'president_discarded':
      return `Hai scartato ${POLICY_NAME[k.card]} e passato: ${cards(k.passed)}.`;
    case 'chancellor_received':
      return `Hai ricevuto: ${cards(k.cards)}.`;
    case 'chancellor_enacted':
      return `Hai promulgato ${POLICY_NAME[k.card]} e scartato ${POLICY_NAME[k.discarded]}.`;
    case 'investigation':
      return `${nameOf(k.targetId)} è del ${PARTY_NAME[k.party]}.`;
    case 'policy_peek':
      return `Prime 3 carte del mazzo: ${cards(k.cards)}.`;
    default:
      return k.type;
  }
}

export { ordinal };
