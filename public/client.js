// Client WebSocket condiviso dalle pagine di prova. Gestisce la riconnessione:
// - sessionStorage (per scheda) per riprendere da solo dopo un ricaricamento o
//   il blocco del telefono;
// - localStorage come copia di riserva, offerta con un pulsante "Riprendi" se la
//   scheda è nuova (così due schede dello stesso browser non si rubano il posto).

const KEY = 'secretParlament.session';

export function savedSession(scope = 'tab') {
  try {
    const store = scope === 'tab' ? sessionStorage : localStorage;
    return JSON.parse(store.getItem(KEY) || 'null');
  } catch {
    return null;
  }
}

function saveSession(s) {
  try {
    if (s) {
      sessionStorage.setItem(KEY, JSON.stringify(s));
      localStorage.setItem(KEY, JSON.stringify(s));
    } else {
      sessionStorage.removeItem(KEY);
      localStorage.removeItem(KEY);
    }
  } catch {
    /* archiviazione non disponibile */
  }
}

/**
 * @param {{ onMessage: (msg) => void, onStatus?: (s: 'connecting'|'open'|'closed') => void, persist?: boolean }} opts
 */
export function connect({ onMessage, onStatus = () => {}, persist = true }) {
  let ws = null;
  let session = persist ? savedSession('tab') : null;
  let retry = 0;
  let stopped = false;
  let timer = null;

  function open() {
    clearTimeout(timer);
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
    onStatus('connecting');
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/ws`);
    ws.onopen = () => {
      retry = 0;
      onStatus('open');
      if (session) ws.send(JSON.stringify({ type: 'resume', code: session.code, token: session.token }));
    };
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'joined') {
        session = { code: msg.code, token: msg.token, playerId: msg.playerId };
        if (persist) saveSession(session);
      }
      if (msg.type === 'error' && msg.code === 'invalid_session') {
        session = null;
        if (persist) saveSession(null);
      }
      if (msg.type === 'left' || msg.type === 'kicked') {
        session = null;
        if (persist) saveSession(null);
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
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'resume', code: s.code, token: s.token }));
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

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
