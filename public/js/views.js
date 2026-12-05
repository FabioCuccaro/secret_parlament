// Pezzi di interfaccia condivisi tra telefono e tavolo: tabellone, giocatori,
// cronologia. Funzioni pure che restituiscono HTML (i dati sono sempre escapati).

import { escapeHtml as esc } from '../client.js';
import { POWER_NAME, POWER_SHORT, ROLE_NAME, PARTY_NAME, logText, visibleLog } from './i18n.js';
import { icon, roleIcon } from './icons.js';

export { esc };

export const initial = (name) => esc([...(name ?? '?').trim()][0]?.toUpperCase() ?? '?');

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
    <span class="pcard-shape">${roleIcon(policy, 34)}</span>
    <span class="pcard-label">${label}</span>
    <span class="pcard-sub">${label === 'Liberale' ? 'Legge liberale' : 'Legge fascista'}</span>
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
    fasSlots.push(`<div class="slot slot-fascist ${i >= 3 ? 'slot-zone' : ''}" title="${power ? POWER_NAME[power] : ''}">${content}</div>`);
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
    ${game.vetoUnlocked ? `<p class="zone-note">${icon.execution(16)} <span>Veto sbloccato: il Cancelliere può proporre di scartare entrambe le carte.</span></p>` : ''}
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
    if (p.isPresident) badges.push('<span class="badge badge-strong">Presidente</span>');
    if (p.isChancellor) badges.push('<span class="badge badge-strong">Cancelliere</span>');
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
      <span class="av">${initial(nameOf(p.id))}</span>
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

export const ATTRIBUTION = `Ispirato a <i>Secret Hitler</i> di Mike Boxleiter, Tommy Maranges e Max Temkin (illustrazioni di Mac Schubert),
  <a href="https://www.secrethitler.com" target="_blank" rel="noopener">secrethitler.com</a>, licenza
  <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/deed.it" target="_blank" rel="noopener">CC BY-NC-SA 4.0</a>.
  Progetto privato e non commerciale, non affiliato agli autori, stessa licenza.`;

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
