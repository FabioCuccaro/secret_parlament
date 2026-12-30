// Client WebSocket condiviso da app, tavolo e pagina di prova. Gestisce la riconnessione:
// - sessionStorage (per scheda) per riprendere da solo dopo un ricaricamento o
//   il blocco del telefono;
// - localStorage come copia di riserva, offerta con un pulsante "Riprendi" se la
//   scheda è nuova (così due schede dello stesso browser non si rubano il posto).

const PLAYER_KEY = 'secretParlament.session';

export function savedSession(scope = 'tab', key = PLAYER_KEY) {
  try {
    const store = scope === 'tab' ? sessionStorage : localStorage;
    return JSON.parse(store.getItem(key) || 'null');
  } catch {
    return null;
  }
}

function saveSession(s, key) {
  try {
    if (s) {
      sessionStorage.setItem(key, JSON.stringify(s));
      localStorage.setItem(key, JSON.stringify(s));
    } else {
      sessionStorage.removeItem(key);
      localStorage.removeItem(key);
    }
  } catch {
    /* archiviazione non disponibile */
  }
}

// Come si salva e si riprende la sessione: posto da giocatore oppure schermo tavolo.
const MODES = {
  player: {
    key: PLAYER_KEY,
    from: (msg) => (msg.type === 'joined' ? { code: msg.code, token: msg.token, playerId: msg.playerId } : undefined),
    resumeMsg: (s) => ({ type: 'resume', code: s.code, token: s.token }),
    ends: ['left', 'kicked'],
  },
  table: {
    key: 'secretParlament.table',
    from: (msg) => (msg.type === 'watching' ? { code: msg.code, token: msg.token } : undefined),
    resumeMsg: (s) => ({ type: 'watchRoom', code: s.code, token: s.token }),
    ends: ['left', 'roomClosed'],
  },
  // Giochi di carte di Haraki (Lanterne, Sincro).
  cards: {
    path: '/ws-giochi',
    key: 'haraki.session',
    from: (msg) => (msg.type === 'joined' ? { code: msg.code, token: msg.token, playerId: msg.playerId } : undefined),
    resumeMsg: (s) => ({ type: 'resume', code: s.code, token: s.token }),
    ends: ['left', 'kicked'],
  },
};

/**
 * @param {{ onMessage: (msg) => void, onStatus?: (s: 'connecting'|'open'|'closed') => void, persist?: boolean, mode?: 'player'|'table'|'cards' }} opts
 */
export function connect({ onMessage, onStatus = () => {}, persist = true, mode = 'player' }) {
  const M = MODES[mode];
  let ws = null;
  let session = persist ? savedSession('tab', M.key) : null;
  let retry = 0;
  let stopped = false;
  let timer = null;

  function open() {
    clearTimeout(timer);
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
    onStatus('connecting');
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}${M.path ?? '/ws'}`);
    ws.onopen = () => {
      retry = 0;
      onStatus('open');
      if (session) ws.send(JSON.stringify(M.resumeMsg(session)));
    };
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      const fresh = M.from(msg);
      if (fresh) {
        session = fresh;
        if (persist) saveSession(session, M.key);
      }
      if ((msg.type === 'error' && msg.code === 'invalid_session') || M.ends.includes(msg.type)) {
        session = null;
        if (persist) saveSession(null, M.key);
      }
      if (msg.type === 'replaced') stopped = true; // il posto è stato preso da un'altra scheda
      onMessage(msg);
    };
    ws.onclose = () => {
      onStatus('closed');
      if (stopped) return;
      const delay = Math.min(10_000, 500 * 2 ** retry++);
      timer = setTimeout(open, delay);
    };
  }

  // Quando il telefono si sblocca, riconnetti subito.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !stopped) open();
  });
  window.addEventListener('online', () => !stopped && open());

  open();
  return {
    send(msg) {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
      else onMessage({ type: 'error', code: 'offline', message: 'non connesso, riprovo…' });
    },
    resume(s) {
      session = s;
      stopped = false;
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(M.resumeMsg(s)));
      else open();
    },
    get session() {
      return session;
    },
  };
}

const ACTION_LABEL = {
  nominate: 'Nomina Cancelliere',
  vote: 'Vota',
  presidentDiscard: 'Scarta carta',
  chancellorEnact: 'Promulga carta',
  proposeVeto: 'Proponi veto',
  vetoResponse: 'Rispondi al veto',
  investigate: 'Indaga',
  specialElection: 'Elezione speciale',
  policyPeek: 'Guarda le prime 3 carte',
  execute: 'Giustizia',
};

/** Elenco di { label, action } concreti a partire da availableActions. */
export function expandActions(view, nameOf) {
  const out = [];
  for (const a of view?.availableActions ?? []) {
    const base = ACTION_LABEL[a.type] ?? a.type;
    if (a.targets) for (const t of a.targets) out.push({ label: `${base}: ${nameOf(t)}`, action: { type: a.type, targetId: t } });
    else if (a.cardIndexes)
      for (const i of a.cardIndexes) out.push({ label: `${base}: ${i + 1} (${view.hand?.[i] ?? '?'})`, action: { type: a.type, cardIndex: i } });
    else if (a.type === 'vote') {
      out.push({ label: 'Ja!', action: { type: 'vote', vote: true } }, { label: 'Nein', action: { type: 'vote', vote: false } });
    } else if (a.type === 'vetoResponse') {
      out.push({ label: 'Accetta veto', action: { type: a.type, accept: true } }, { label: 'Rifiuta veto', action: { type: a.type, accept: false } });
    } else out.push({ label: base, action: { type: a.type } });
  }
  return out;
}

/**
 * Modalità di prova: sceglie una mossa valida a caso tra le viste di tutti i
 * giocatori (escluso `skipId`). Restituisce { playerId, action } o null.
 */
export function pickRandomMove(views, skipId, nameOf = (id) => id) {
  const candidates = [];
  for (const [id, v] of Object.entries(views ?? {})) {
    if (id === skipId || !v?.game) continue;
    const voted = v.game.availableActions.find((a) => a.type === 'vote')?.hasVoted;
    for (const a of expandActions(v.game, nameOf)) if (!(a.action.type === 'vote' && voted)) candidates.push({ playerId: id, action: a.action });
  }
  return candidates.length ? candidates[Math.floor(Math.random() * candidates.length)] : null;
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
