// Replay a fine partita: si riavvolge il tavolo passo per passo con i ruoli
// svelati. Il server manda i fotogrammi solo quando la partita è finita.
// Modulo condiviso da telefono e tavolo: restituisce HTML e gestisce i comandi.

import { ATTRIBUTION, avatar, boardHtml, esc, lastVotes, logHtml, makeNameOf, policyTile, voteChip } from './views.js';
import { ROLE_NAME, WIN_REASON, logText } from './i18n.js';
import { icon, roleIcon } from './icons.js';

const AUTO_MS = 2200;
const PARTY = { liberal: 'liberale', fascist: 'fascista' };

/** Stato di un replay in corso. `onChange` viene chiamato quando serve ridisegnare. */
export function createReplay(data, onChange) {
  const rp = {
    data,
    i: 0,
    auto: false,
    timer: null,
    get last() {
      return data.frames.length - 1;
    },
    go(i) {
      const next = Math.max(0, Math.min(rp.last, i));
      if (next !== rp.i) {
        rp.i = next;
        onChange();
      }
      if (rp.i === rp.last && rp.auto) rp.toggleAuto(false);
    },
    step(d) {
      rp.go(rp.i + d);
    },
    /** Salta al primo passo del turno precedente/successivo (d = -1 o +1). */
    round(d) {
      const f = data.frames;
      const cur = f[rp.i].round;
      if (d > 0) {
        const j = f.findIndex((x, k) => k > rp.i && x.round > cur);
        return rp.go(j < 0 ? rp.last : j);
      }
      const start = f.findIndex((x) => x.round === cur);
      if (rp.i > start) return rp.go(start);
      const prevStart = f.findIndex((x) => x.round === cur - 1);
      rp.go(prevStart < 0 ? 0 : prevStart);
    },
    toggleAuto(on = !rp.auto) {
      rp.auto = on;
      clearInterval(rp.timer);
      rp.timer = null;
      if (on) {
        if (rp.i === rp.last) rp.i = 0;
        rp.timer = setInterval(() => rp.step(1), AUTO_MS);
      }
      onChange();
    },
    stop() {
      clearInterval(rp.timer);
      rp.timer = null;
      rp.auto = false;
    },
  };
  return rp;
}

/** Comandi del replay: nomi di `data-act` → funzione. `close` chiude il replay. */
export function replayHandlers(getReplay, close) {
  return {
    rpClose: () => close(),
    rpPrev: () => getReplay()?.step(-1),
    rpNext: () => getReplay()?.step(1),
    rpFirst: () => getReplay()?.go(0),
    rpLast: () => getReplay()?.go(Infinity),
    rpRoundPrev: () => getReplay()?.round(-1),
    rpRoundNext: () => getReplay()?.round(1),
    rpAuto: () => getReplay()?.toggleAuto(),
  };
}

/** Frecce della tastiera e cursore (evento `change`). Restituisce la funzione per smontare. */
export function bindReplayInput(root, getReplay) {
  const onKey = (ev) => {
    const rp = getReplay();
    if (!rp || ev.target.closest?.('input[type=text],input[type=password]')) return;
    if (ev.key === 'ArrowRight') rp.step(1);
    else if (ev.key === 'ArrowLeft') rp.step(-1);
    else if (ev.key === 'Home') rp.go(0);
    else if (ev.key === 'End') rp.go(Infinity);
    else return;
    ev.preventDefault();
  };
  const onChange = (ev) => {
    if (ev.target.matches?.('[data-rp-slider]')) getReplay()?.go(Number(ev.target.value));
  };
  document.addEventListener('keydown', onKey);
  root.addEventListener('change', onChange);
  return () => {
    document.removeEventListener('keydown', onKey);
    root.removeEventListener('change', onChange);
  };
}

const pol = (p) => `<b class="rp-${p}">${PARTY[p]}</b>`;

/** Cosa è successo in questo passo, in frasi (con i dettagli che durante la partita erano segreti). */
export function stepLines(data, i, nameOf) {
  const f = data.frames[i];
  const prev = i > 0 ? data.frames[i - 1] : null;
  if (!prev) return ['Si parte: i ruoli sono già svelati. Usa i pulsanti per avanzare.'];
  const a = f.action;
  const n = (id) => esc(nameOf(id));
  const lines = [];
  const skip = new Set();
  switch (a.type) {
    case 'vote':
      lines.push(`${n(a.playerId)} vota <b>${a.vote ? 'Ja' : 'Nein'}</b>.`);
      break;
    case 'presidentDiscard': {
      const gone = prev.hand[a.cardIndex];
      const passed = prev.hand.filter((_, k) => k !== a.cardIndex);
      lines.push(`Il Presidente ${n(a.playerId)} aveva ${prev.hand.map(pol).join(', ')}: scarta una legge ${pol(gone)} e passa ${passed.map(pol).join(' e ')} al Cancelliere.`);
      skip.add('president_discarded');
      break;
    }
    case 'chancellorEnact': {
      const enacted = prev.hand[a.cardIndex];
      const gone = prev.hand.find((_, k) => k !== a.cardIndex);
      lines.push(`Il Cancelliere ${n(a.playerId)} promulga una legge ${pol(enacted)} e scarta una ${pol(gone)}.`);
      break;
    }
    case 'policyPeek':
      if (f.revealed?.cards) lines.push(`${n(a.playerId)} vede le prime 3 carte: ${f.revealed.cards.map(pol).join(', ')}.`);
      skip.add('policy_peek');
      break;
    case 'investigate':
      if (f.revealed) lines.push(`${n(a.playerId)} indaga su ${n(a.targetId)}: appartiene al partito ${pol(f.revealed.party)}.`);
      skip.add('investigated');
      break;
    default:
  }
  for (const e of data.log.slice(prev.logLen, f.logLen)) {
    if (skip.has(e.type) || e.type === 'round_started') continue;
    lines.push(logText(e, n));
  }
  // un nuovo turno è già mostrato nell'intestazione, ma serve a chi segue le righe
  const started = data.log.slice(prev.logLen, f.logLen).find((e) => e.type === 'round_started');
  if (started) lines.push(logText(started, n));
  return lines.length ? lines : ['…'];
}

function playersRows(f, room, logGame) {
  const nameOf = makeNameOf(room);
  const votes = f.votes ?? lastVotes(logGame)?.votes ?? null; // voti in corso, o quelli dell'ultima votazione
  return `<ul class="rp-players">${f.players
    .map((p) => {
      const plate = p.isPresident
        ? '<span class="tag badge-strong badge-pres">Presidente</span>'
        : p.isChancellor
          ? '<span class="tag badge-strong badge-canc">Cancelliere</span>'
          : p.isNominee
            ? '<span class="tag badge-muted">Candidato</span>'
            : '';
      return `<li class="rp-player ${p.alive ? '' : 'is-dead'} ${p.isPresident || p.isChancellor ? 'is-gov' : ''}">
        ${avatar(room, p.id)}
        <span class="rp-name">${esc(nameOf(p.id))}</span>
        <span class="tag tag-${p.role === 'liberal' ? 'liberal' : 'fascist'}">${roleIcon(p.role, 13)} ${ROLE_NAME[p.role]}</span>
        ${plate}
        ${p.alive ? '' : `<span class="tag badge-dead">${icon.skull(12)} giustiziato</span>`}
        ${votes && p.id in votes ? voteChip(votes[p.id]) : ''}
      </li>`;
    })
    .join('')}</ul>`;
}

function handHtml(f, nameOf) {
  if (!f.hand.length) return '';
  const who = f.phase === 'legislative_president' ? `in mano al Presidente ${esc(nameOf(f.presidentId))}` : `in mano al Cancelliere ${esc(nameOf(f.chancellorId))}`;
  return `<div class="card rp-hand"><div class="label">Carte ${who}</div><div class="rp-tiles">${f.hand.map((p) => policyTile(p)).join('')}</div></div>`;
}

/** Schermata del replay (HTML). `room` serve per nomi e sigilli dei giocatori. */
export function replayHtml(rp, room) {
  const { data } = rp;
  const f = data.frames[rp.i];
  const nameOf = makeNameOf(room);
  const lines = stepLines(data, rp.i, nameOf);
  const over = rp.i === rp.last;
  const w = data.winner;
  const logGame = { log: data.log.slice(0, f.logLen) };
  return `<main class="screen rp">
    <header class="rp-head">
      <div><div class="label">Replay della partita</div>
      <h1 class="title">Turno ${f.round} · passo ${rp.i} di ${rp.last}</h1></div>
      <button type="button" class="btn btn-ghost btn-sm" data-act="rpClose">Chiudi</button>
    </header>
    <section class="card rp-now" aria-live="polite">
      <ul class="rp-lines">${lines.map((l) => `<li>${l}</li>`).join('')}</ul>
      ${over && w ? `<p class="rp-end"><b>Vincono i ${w.party === 'liberal' ? 'Liberali' : 'Fascisti'}.</b> ${WIN_REASON[w.reason]}</p>` : ''}
    </section>
    <div class="rp-controls" role="group" aria-label="Comandi del replay">
      <button type="button" class="btn btn-ghost btn-sm" data-act="rpFirst" ${rp.i === 0 ? 'disabled' : ''} title="Inizio">⏮</button>
      <button type="button" class="btn btn-ghost btn-sm" data-act="rpRoundPrev" ${rp.i === 0 ? 'disabled' : ''} title="Turno precedente">Turno ◀</button>
      <button type="button" class="btn btn-ghost btn-sm" data-act="rpPrev" ${rp.i === 0 ? 'disabled' : ''} title="Passo indietro">◀</button>
      <button type="button" class="btn btn-primary btn-sm" data-act="rpAuto" aria-pressed="${rp.auto}">${rp.auto ? '⏸ Pausa' : '▶ Avvio'}</button>
      <button type="button" class="btn btn-ghost btn-sm" data-act="rpNext" ${over ? 'disabled' : ''} title="Passo avanti">▶</button>
      <button type="button" class="btn btn-ghost btn-sm" data-act="rpRoundNext" ${over ? 'disabled' : ''} title="Turno successivo">Turno ▶</button>
      <button type="button" class="btn btn-ghost btn-sm" data-act="rpLast" ${over ? 'disabled' : ''} title="Fine">⏭</button>
    </div>
    <input class="rp-slider" data-rp-slider type="range" min="0" max="${rp.last}" value="${rp.i}" aria-label="Passo della partita">
    <div class="rp-cols">
      <div class="rp-col">
        ${boardHtml(f)}
        ${handHtml(f, nameOf)}
      </div>
      <div class="rp-col">
        <div class="card"><div class="label">Giocatori e ruoli</div>${playersRows(f, room, logGame)}</div>
        <details class="card" open><summary class="label">Cronologia fino a qui</summary>${logHtml(logGame, room, { limit: 60 })}</details>
      </div>
    </div>
    <footer class="foot"><p class="small">Frecce ← → per scorrere. Questo replay si vede solo a partita finita.</p><p class="attrib">${ATTRIBUTION}</p></footer>
  </main>`;
}
