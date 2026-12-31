// Passaggio dall'ingresso di Haraki alla pagina del gioco: nome, codice e
// password restano solo nella scheda e vengono cancellati appena letti.
const KEY = 'haraki.pending';

export function setPending(data) {
  sessionStorage.setItem(KEY, JSON.stringify(data));
}

/** Il messaggio da inviare al server, se la richiesta è per questa pagina. */
export function takePending(target) {
  try {
    const data = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
    if (!data || data.target !== target) return null;
    sessionStorage.removeItem(KEY);
    return data.msg;
  } catch {
    return null;
  }
}

export function forgetTabSession(key) {
  try {
    sessionStorage.removeItem(key);
  } catch {
    /* niente */
  }
}
