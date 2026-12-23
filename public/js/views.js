// Pezzi di interfaccia condivisi tra telefono e tavolo: tabellone, giocatori,
// cronologia. Funzioni pure che restituiscono HTML (i dati sono sempre escapati).

import { escapeHtml as esc } from '../client.js';
import { PLAYER_RULE, POWER_NAME, POWER_SHORT, POWER_TEXT, ROLE_NAME, PARTY_NAME, logText, visibleLog } from './i18n.js';
import { ROUND_END, STEPS, stepIndex, whoActs } from './turn.js';
import { icon, roleIcon } from './icons.js';
import { seal } from './emblems.js';
import { partyEmblem } from './art.js';

export { esc };

export const initial = (name) => esc([...(name ?? '?').trim()][0]?.toUpperCase() ?? '?');

/** Sigillo del giocatore (per id o per nome) al posto dell'iniziale. */
export function avatar(room, who, large = false) {
  const p = (room?.players ?? []).find((x) => x.id === who || x.name === who);
  return seal(p?.emblem, { large });
}

export function makeNameOf(room) {
  const names = new Map((room?.players ?? []).map((p) => [p.id, p.name]));
  return (id) => names.get(id) ?? '?';
}

/** Tessera di una legge promulgata (colore + forma + etichetta). */
export function policyTile(policy, size = 'md') {
  return `<div class="tile tile-${policy} tile-${size}">${roleIcon(policy, size === 'lg' ? 24 : 16)}<span>${policy === 'liberal' ? 'Liberale' : 'Fascista'}</span></div>`;
}

/** Carta in mano (per Presidente e Cancelliere). */
export function policyCard(policy, { index, selected, action } = {}) {
  const label = policy === 'liberal' ? 'Liberale' : 'Fascista';
  return `<button type="button" class="pcard pcard-${policy} ${selected ? 'is-selected' : ''}" data-act="${action}" data-i="${index}" aria-pressed="${selected ? 'true' : 'false'}">
    <span class="pcard-shape"><span class="pcard-emblem">${partyEmblem(policy)}</span></span>
    <span class="pcard-lines" aria-hidden="true"><i></i><i></i><i></i></span>
    <span class="pcard-bottom"><span class="pcard-label">${label}</span>
    <span class="pcard-sub">${label === 'Liberale' ? 'Legge liberale' : 'Legge fascista'}</span></span>
    ${selected ? `<span class="pcard-mark">${icon.check(16)}</span>` : ''}
  </button>`;
}

export function boardHtml(game, { big = false } = {}) {
  const lib = game.policies.liberal;
  const fas = game.policies.fascist;
  const size = big ? 'lg' : 'md';
  const libSlots = [];
  for (let i = 0; i < 5; i++) {
    if (i < lib) libSlots.push(policyTile('liberal', size));
    else
      libSlots.push(
        `<div class="slot slot-liberal">${i === 4 ? `${icon.flag(big ? 22 : 18)}<span>Vittoria</span>` : ''}</div>`,
      );
  }
  const fasSlots = [];
  for (let i = 0; i < 6; i++) {
    if (i < fas) {
      fasSlots.push(policyTile('fascist', size));
      continue;
    }
    const power = game.fascistTrack[i];
    const content =
      i === 5
        ? `${icon.hitler(big ? 22 : 18)}<span>Vittoria</span>`
        : power
          ? `${icon[power](big ? 22 : 18)}<span>${POWER_SHORT[power]}</span>`
          : '';
    const vetoMark = i === 4 ? `<span class="slot-veto ${game.vetoUnlocked ? 'is-on' : ''}" title="Veto">${icon.veto(12)}</span>` : '';
    fasSlots.push(`<div class="slot slot-fascist ${i >= 3 ? 'slot-zone' : ''} ${i === 4 ? 'slot-has-veto' : ''}" title="${power ? POWER_NAME[power] : ''}${i === 4 ? ' · veto dalla 5ª legge' : ''}">${vetoMark}${content}</div>`);
  }
  const tracker = [0, 1, 2]
    .map((i) => `<span class="dot ${i < game.electionTracker ? 'is-on' : ''}" aria-hidden="true"></span>`)
    .join('');
  return `<section class="board ${big ? 'board-big' : ''}" aria-label="Tabellone">
    <div class="track">
      <div class="track-head"><span class="label label-liberal">${icon.liberal(14)} Leggi liberali</span><span class="count">${lib} / 5</span></div>
      <div class="slots">${libSlots.join('')}</div>
    </div>
    <div class="track">
      <div class="track-head"><span class="label label-fascist">${icon.fascist(14)} Leggi fasciste</span><span class="count">${fas} / 6</span></div>
      <div class="slots">${fasSlots.join('')}</div>
    </div>
    ${game.hitlerZone ? `<p class="zone-note">${icon.hitler(16)} <span>Zona Hitler: se Hitler viene eletto Cancelliere, vincono i Fascisti.</span></p>` : ''}
    ${game.vetoUnlocked ? `<p class="zone-note">${icon.veto(16)} <span>Veto sbloccato: il Cancelliere può proporre di scartare entrambe le carte.</span></p>` : ''}
    <div class="board-meta">
      <div class="meta"><span class="label">Governi falliti</span><span class="dots" role="img" aria-label="${game.electionTracker} su 3">${tracker}</span></div>
      <div class="meta"><span class="label">Mazzo</span><b>${game.deckCount}</b></div>
      <div class="meta"><span class="label">Scarti</span><b>${game.discardCount}</b></div>
    </div>
  </section>`;
}

/** Voti dell'ultima votazione, finché non c'è una nuova nomina. */
export function lastVotes(game) {
  const log = game?.log ?? [];
  for (let i = log.length - 1; i >= 0; i--) {
    if (log[i].type === 'nominated') return null;
    if (log[i].type === 'election_result') return log[i];
  }
  return null;
}

/** Dati pubblici per giocatore ricavati dal registro: leggi promulgate come Presidente/Cancelliere e voti dati. */
export function playerStats(game) {
  const stats = new Map(game.players.map((p) => [p.id, { laws: [], ja: 0, nein: 0 }]));
  for (const e of game.log ?? []) {
    if (e.type === 'policy_enacted') {
      for (const id of [e.presidentId, e.chancellorId]) stats.get(id)?.laws.push(e.policy);
    } else if (e.type === 'election_result') {
      for (const [id, vote] of Object.entries(e.votes ?? {})) {
        const s = stats.get(id);
        if (s) s[vote ? 'ja' : 'nein']++;
      }
    }
  }
  return stats;
}

export function voteChip(v) {
  return v === undefined ? '' : `<span class="vote ${v ? 'vote-ja' : 'vote-nein'}">${v ? 'Ja!' : 'Nein'}</span>`;
}

function roleTag(role) {
  return `<span class="tag tag-${role === 'liberal' ? 'liberal' : 'fascist'}">${roleIcon(role, 13)} ${ROLE_NAME[role]}</span>`;
}

function partyTag(party) {
  return `<span class="tag tag-${party}">${roleIcon(party, 13)} ${party === 'liberal' ? 'Liberale' : 'Fascista'} (indagato)</span>`;
}

/**
 * Elenco dei giocatori in ordine di turno.
 * opts: youId, showRoles (ruoli noti al giocatore), table (stile tavolo).
 */
export function playersHtml(game, room, { youId = null, table = false } = {}) {
  const nameOf = makeNameOf(room);
  const conn = new Map(room.players.map((p) => [p.id, p.connected]));
  const ev = lastVotes(game);
  const rows = game.players.map((p) => {
    const badges = [];
    if (p.isPresident) badges.push('<span class="badge badge-strong badge-pres">Presidente</span>');
    if (p.isChancellor) badges.push('<span class="badge badge-strong badge-canc">Cancelliere</span>');
    if (p.isNominee) badges.push('<span class="badge">Candidato</span>');
    if (!p.alive) badges.push(`<span class="badge badge-dead">${icon.skull(12)} giustiziato</span>`);
    else if (p.termLimited && game.phase === 'nomination') badges.push('<span class="badge badge-muted">non eleggibile</span>');
    if (p.investigated && !p.party && game.phase !== 'game_over') badges.push('<span class="badge badge-muted">indagato</span>');
    if (p.role && p.id !== youId) badges.push(roleTag(p.role));
    else if (!p.role && p.party) badges.push(partyTag(p.party));
    if (conn.get(p.id) === false && p.alive && !room.debug) badges.push('<span class="badge badge-muted">offline</span>');
    const voted = game.phase === 'election' && p.alive ? `<span class="voted ${p.hasVoted ? 'is-on' : ''}">${p.hasVoted ? 'ha votato' : 'deve votare'}</span>` : '';
    const vote = ev && p.alive ? voteChip(ev.votes[p.id]) : '';
    return `<li class="pl ${p.alive ? '' : 'is-dead'} ${p.id === youId ? 'is-me' : ''} ${p.isPresident || p.isChancellor ? 'is-gov' : ''}">
      ${avatar(room, p.id)}
      <span class="pl-main"><span class="pl-name">${esc(nameOf(p.id))}${p.id === youId ? ' <small>(tu)</small>' : ''}</span>
      <span class="badges">${badges.join('')}</span></span>
      ${voted}${vote}
    </li>`;
  });
  return `<ol class="players ${table ? 'players-table' : ''}">${rows.join('')}</ol>`;
}

export function logHtml(game, room, { limit = 40 } = {}) {
  const nameOf = (id) => esc(makeNameOf(room)(id));
  const items = visibleLog(game.log).slice(0, limit);
  return `<ol class="log">${items
    .map((e) => `<li><span class="log-round">T${e.round}</span><span>${logText(e, nameOf)}</span></li>`)
    .join('')}</ol>`;
}

export const ATTRIBUTION = `Ispirato a <i>Secret Hitler</i> di Mike Boxleiter, Tommy Maranges e Max Temkin (illustrazioni di Mackenzie Schubert),
  <a href="https://www.secrethitler.com" target="_blank" rel="noopener">secrethitler.com</a>, licenza
  <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/deed.it" target="_blank" rel="noopener">CC BY-NC-SA 4.0</a>.
  Progetto privato e non commerciale, adattato in app, grafica originale, non affiliato agli autori, stessa licenza.`;

/** Frase su cosa sta succedendo ora, uguale per tutti (usata da tavolo e telefono). */
export function publicStatus(game, room) {
  const n = (id) => esc(makeNameOf(room)(id));
  switch (game.phase) {
    case 'nomination':
      return { title: 'Nomina del Cancelliere', text: `${n(game.presidentId)} sta scegliendo il Cancelliere.` };
    case 'election':
      return {
        title: 'Votazione',
        text: `${n(game.presidentId)} propone ${n(game.nomineeId)} come Cancelliere. Hanno votato ${game.players.filter((p) => p.hasVoted).length} su ${game.players.filter((p) => p.alive).length}.`,
      };
    case 'legislative_president':
      return { title: 'Sessione legislativa', text: `Il Presidente ${n(game.presidentId)} sta scartando una delle 3 carte.` };
    case 'legislative_chancellor':
      return { title: 'Sessione legislativa', text: `Il Cancelliere ${n(game.chancellorId)} sta scegliendo quale legge promulgare.` };
    case 'veto':
      return { title: 'Veto proposto', text: `${n(game.chancellorId)} propone il veto. ${n(game.presidentId)} deve decidere.` };
    case 'executive_action':
      return { title: `Potere: ${POWER_NAME[game.pendingPower]}`, text: `${n(game.presidentId)} sta usando il potere presidenziale.` };
    case 'game_over':
      return {
        title: `Vincono i ${game.winner.party === 'liberal' ? 'Liberali' : 'Fascisti'}`,
        text: '',
      };
    default:
      return { title: '', text: '' };
  }
}

export { PARTY_NAME };

/** Sblocco per l'host: gioca una mossa neutra al posto di chi è offline da un po', oppure torna alla sala. */
function stuckHtml(ids, nameOf) {
  const btns = ids
    .map((id) => `<button type="button" class="btn btn-ghost btn-sm" data-act="force" data-id="${esc(id)}">Gioca per ${esc(nameOf(id))}</button>`)
    .join('');
  return `<div class="stuck"><p class="small">Chi aspettiamo è offline da un po'. Può rientrare con lo stesso nome, codice e password. Oppure:</p>${btns}<button type="button" class="btn btn-ghost btn-sm" data-act="backToLobby">Torna alla sala d’attesa</button></div>`;
}

/**
 * "Il turno in breve": i 4 passi con quello attuale evidenziato, chi deve agire
 * ora e, a richiesta, la spiegazione completa. Uguale per telefono e tavolo.
 */
export function turnStrip(game, room, { youId = null, open = false, hostActions = false } = {}) {
  const idx = stepIndex(game.phase);
  if (idx < 0) return '';
  const nameOf = makeNameOf(room);
  const act = whoActs(game);
  const you = youId && act.ids.includes(youId);
  const info = new Map(room.players.map((p) => [p.id, p]));
  const off = (id) => (info.get(id)?.connected === false && !room.debug ? ' <span class="badge badge-muted">offline</span>' : '');
  const label = (id) => `${esc(nameOf(id))}${off(id)}`;
  const stuck = act.ids.filter((id) => info.get(id)?.canForce && id !== youId);
  let who;
  if (game.phase === 'election') {
    who = you ? 'Devi votare tu.' : act.ids.length ? `Mancano: ${act.ids.map(label).join(', ')}.` : 'Hanno votato tutti.';
  } else {
    const n = act.ids.map(label).join(', ');
    who = you ? `Tocca a te: ${act.text}.` : `Ora ${act.role ? `il ${act.role} ` : ''}<b>${n}</b> ${act.text}.`;
  }
  const chips = STEPS.map(
    (st, i) => `<li class="step ${i === idx ? 'is-now' : ''} ${i < idx ? 'is-done' : ''}" ${i === idx ? 'aria-current="step"' : ''}><span class="step-n">${i + 1}</span><span>${st.label}</span></li>`,
  ).join('');
  const help = STEPS.map((st, i) => `<li><b>${i + 1}. ${st.label}</b> (${st.who}): ${st.text}</li>`).join('');
  return `<section class="card turn" aria-label="Il turno in breve">
    <div class="card-head"><span class="label">Il turno in breve</span><span class="label">Turno ${game.round}</span></div>
    <ol class="steps">${chips}</ol>
    <p class="turn-who ${you ? 'is-you' : ''}">${who}</p>
    ${hostActions && stuck.length ? stuckHtml(stuck, nameOf) : ''}
    <details ${open ? 'open' : ''}><summary class="small">Come funziona il turno</summary>
      <ol class="help">${help}</ol>
      <p class="small">${ROUND_END}</p>
    </details>
  </section>`;
}

/* ------------------------------------------------- plancia da tavolo (D4) */

/** Foglio "articolo" di una legge promulgata. */
function articleHtml(policy, n) {
  const word = policy === 'liberal' ? 'Liberale' : 'Fascista';
  return `<div class="art art-${policy}">
    <span class="art-head"><span class="art-emblem">${partyEmblem(policy)}</span><span class="art-title"><span class="art-word">${word}</span><span class="art-sub">Articolo</span></span></span>
    <span class="art-rule"></span>
    <span class="art-lines" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>
    <span class="art-seal">N° ${String(n).padStart(2, '0')} · approvata</span>
  </div>`;
}

function spaceHtml(kind, inner, extra = '', n = '') {
  return `<div class="space space-${kind} ${extra}">${n ? `<span class="space-no">${n}</span>` : ''}${inner}</div>`;
}

/** Le due plance (liberale e fascista) con leggi, poteri e tracciato dei governi falliti. */
export function tableBoardsHtml(game) {
  const lib = game.policies.liberal;
  const fas = game.policies.fascist;
  const libSpaces = [];
  for (let i = 0; i < 5; i++) {
    if (i < lib) libSpaces.push(articleHtml('liberal', i + 1));
    else if (i === 4) libSpaces.push(spaceHtml('end', `${icon.flag(28)}<b>Vittoria</b><span>5ª legge liberale: vincono i Liberali</span>`, '', 5));
    else libSpaces.push(spaceHtml('empty', '', '', i + 1));
  }
  const holes = ['Inizio', '1°', '2°', '3°']
    .map((label, i) => `<div class="hole-wrap"><span class="hole ${i === game.electionTracker ? 'has-pawn' : ''}">${i === game.electionTracker ? '<span class="pawn"></span>' : ''}</span><span class="hole-label">${label}</span></div>`)
    .join('<span class="hole-arrow" aria-hidden="true">›</span>');

  const fasSpaces = [];
  for (let i = 0; i < 6; i++) {
    if (i < fas) {
      const art = articleHtml('fascist', i + 1);
      // la 5ª legge copre la casella: il sigillo del veto resta sopra la carta
      fasSpaces.push(i === 4 ? art.replace(/<\/div>\s*$/, `<span class="veto-badge is-on">${icon.veto(18)}<em>Veto</em></span></div>`) : art);
      continue;
    }
    if (i === 5) {
      fasSpaces.push(spaceHtml('end', `${icon.hitler(28)}<b>Vittoria</b><span>6ª legge fascista: vincono i Fascisti</span>`, '', 6));
      continue;
    }
    const power = game.fascistTrack[i];
    const text = power ? POWER_TEXT[power] : 'Nessun potere';
    const veto = i === 4 ? `<span class="veto-badge ${game.vetoUnlocked ? 'is-on' : ''}" title="Dalla 5ª legge fascista il Cancelliere può proporre il veto">${icon.veto(18)}<em>Veto${game.vetoUnlocked ? ' attivo' : ''}</em></span>` : '';
    fasSpaces.push(spaceHtml(power ? 'power' : 'plain', `${veto}${power ? `<span class="power-ico">${icon[power](64)}</span>` : ''}<b>${power ? POWER_NAME[power] : ''}</b><span>${text}</span>`, i === 4 ? 'space-veto' : '', i + 1));
  }
  const title = (kind, word) => `<div class="plancia-title">${icon[kind](22)}<span class="plaque">${word}</span>${icon[kind](22)}</div><div class="frieze frieze-${kind}" aria-hidden="true"></div>`;
  return `<div class="plance">
    <section class="plancia plancia-lib" aria-label="Plancia liberale">
      ${title('liberal', 'Liberali')}
      <div class="spaces">${libSpaces.join('')}</div>
      <div class="tracker" role="img" aria-label="Governi falliti: ${game.electionTracker} su 3">
        <span class="label">Governi<br>falliti</span>${holes}<span class="tracker-note">Al terzo si ha il caos: si promulga la prima carta del mazzo.</span>
      </div>
    </section>
    <section class="plancia plancia-fas" aria-label="Plancia fascista">
      ${title('fascist', 'Fascisti')}
      <div class="spaces">${fasSpaces.join('')}
        <div class="zone ${game.hitlerZone ? 'is-on' : ''}">${icon.hitler(14)}<span>Zona Hitler: se Hitler è eletto Cancelliere vincono i Fascisti${game.hitlerZone ? ' (attiva!)' : ''}</span></div>
      </div>
      <p class="label plancia-rule">${PLAYER_RULE[game.playerCount] ?? ''}</p>
    </section>
  </div>`;
}

/** Pila di carte (mazzo o scarti) con dorso a strisce diagonali. */
export function pileHtml(label, n, sub) {
  return `<div class="pile-wrap"><div class="pile"><span class="pile-top"><b>${label}</b><span class="pile-n">${n}</span><span class="label">carte</span></span></div><span class="label">${sub}</span></div>`;
}

/** Scheda di voto in miniatura: coperta, vuota (non ha ancora votato) o scoperta. */
export function miniBallot(state, vote) {
  if (state === 'open') return '<span class="mb mb-wait">deve<br>votare</span>';
  if (state === 'hidden') return '<span class="mb mb-back" aria-label="ha votato">?</span>';
  return vote ? `<span class="mb mb-ja">${icon.check(14)}Ja!</span>` : `<span class="mb mb-nein">${icon.close(14)}Nein</span>`;
}
