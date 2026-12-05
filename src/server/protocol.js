// Validazione dei messaggi in arrivo dai client. Tutto ciò che arriva dal
// telefono è considerato non affidabile: si accettano solo campi noti e tipi
// corretti, e l'id del giocatore lo decide sempre il server.

import { ACTION } from '../engine/index.js';

export class ProtocolError extends Error {
  constructor(code, message) {
    super(message ?? code);
    this.code = code;
  }
}

const fail = (code, message) => {
  throw new ProtocolError(code, message);
};

export const NAME_MAX = 20;
/** Simboli disponibili ai giocatori (il disegno sta nel client). */
export const EMBLEMS = Object.freeze(['gufo', 'volpe', 'torre', 'stella', 'chiave', 'bilancia', 'luna', 'fiamma', 'ancora', 'cilindro', 'occhio', 'penna']);
export const PASSWORD_MIN = 3;
export const PASSWORD_MAX = 64;
const CODE_RE = /^[A-Z]{4}$/;
const TOKEN_RE = /^[a-f0-9]{48}$/;
const ID_RE = /^[a-z0-9]{1,16}$/;

export function parseMessage(raw) {
  let msg;
  try {
    msg = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8'));
  } catch {
    fail('bad_json', 'messaggio non valido');
  }
  if (!msg || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.type !== 'string') {
    fail('bad_message', 'messaggio non valido');
  }
  return msg;
}

/** Normalizza un nome: spazi compattati, niente caratteri di controllo. */
export function cleanName(name) {
  if (typeof name !== 'string') fail('invalid_name', 'nome mancante');
  // eslint-disable-next-line no-control-regex
  const n = name.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e]/g, '').replace(/\s+/g, ' ').trim();
  if (n.length < 1 || [...n].length > NAME_MAX) fail('invalid_name', `il nome deve avere da 1 a ${NAME_MAX} caratteri`);
  return n;
}

export function cleanPassword(pw) {
  if (typeof pw !== 'string' || pw.length < PASSWORD_MIN || pw.length > PASSWORD_MAX) {
    fail('invalid_password', `la password deve avere da ${PASSWORD_MIN} a ${PASSWORD_MAX} caratteri`);
  }
  return pw;
}

export function cleanCode(code) {
  if (typeof code !== 'string') fail('invalid_code', 'codice stanza mancante');
  const c = code.trim().toUpperCase();
  if (!CODE_RE.test(c)) fail('invalid_code', 'codice stanza non valido');
  return c;
}

export function cleanToken(token) {
  if (typeof token !== 'string' || !TOKEN_RE.test(token)) fail('invalid_session', 'sessione non valida');
  return token;
}

export function cleanEmblem(e) {
  if (typeof e !== 'string' || !EMBLEMS.includes(e)) fail('invalid_emblem', 'simbolo non valido');
  return e;
}

export function cleanPlayerId(id) {
  if (typeof id !== 'string' || !ID_RE.test(id)) fail('invalid_target', 'giocatore non valido');
  return id;
}

const ACTION_FIELDS = {
  [ACTION.NOMINATE]: { targetId: 'id' },
  [ACTION.VOTE]: { vote: 'bool' },
  [ACTION.PRESIDENT_DISCARD]: { cardIndex: 'index' },
  [ACTION.CHANCELLOR_ENACT]: { cardIndex: 'index' },
  [ACTION.PROPOSE_VETO]: {},
  [ACTION.VETO_RESPONSE]: { accept: 'bool' },
  [ACTION.INVESTIGATE]: { targetId: 'id' },
  [ACTION.SPECIAL_ELECTION]: { targetId: 'id' },
  [ACTION.POLICY_PEEK]: {},
  [ACTION.EXECUTE]: { targetId: 'id' },
};

/**
 * Ricostruisce un'azione di gioco pulita: solo i campi previsti per quel tipo,
 * con il tipo giusto, e `playerId` imposto dal server (mai preso dal client).
 */
export function cleanAction(action, playerId) {
  if (!action || typeof action !== 'object' || Array.isArray(action)) fail('invalid_action', 'azione mancante');
  const fields = Object.hasOwn(ACTION_FIELDS, action.type) ? ACTION_FIELDS[action.type] : null;
  if (!fields) fail('invalid_action', 'azione sconosciuta');
  const out = { type: action.type, playerId };
  for (const [key, kind] of Object.entries(fields)) {
    const v = action[key];
    if (kind === 'bool' && typeof v !== 'boolean') fail('invalid_action', `${key} deve essere vero o falso`);
    if (kind === 'index' && !(Number.isInteger(v) && v >= 0 && v <= 2)) fail('invalid_action', `${key} non valido`);
    if (kind === 'id') cleanPlayerId(v);
    out[key] = v;
  }
  return out;
}
