// Schermo "tavolo": PC, TV o condivisione schermo su Discord. Riceve solo la
// vista pubblica (nessun ruolo, nessuna carta in mano) finché la partita non finisce.

import { connect, savedSession } from '../client.js';
import { ATTRIBUTION, avatar, esc, lastVotes, logHtml, makeNameOf, miniBallot, pileHtml, playerStats, publicStatus, tableBoardsHtml, turnStrip } from './views.js';
import { ROLE_NAME, WIN_REASON, errorText } from './i18n.js';
import { icon, roleIcon } from './icons.js';
import { applyTheme, themeSwitcher } from './theme.js';
import { bindReplayInput, createReplay, replayHtml } from './replay.js';

const $app = document.getElementById('app');
const $toast = document.getElementById('toast');
let view = null;
let conn = 'connecting';
let formShown = false;
let debugMode = false;
let replay = null; // replay a fine partita
const HISTORY_KEY = 'secretParlament.tableHistory';
function showHistory() {
  try {
    return localStorage.getItem(HISTORY_KEY) === '1';
  } catch {
    return false;
  }
}

applyTheme();

const client = connect({
  mode: 'table',
  onStatus(s) {
    conn = s;
    render();
  },
  onMessage(msg) {
    if (msg.type === 'error') toast(errorText(msg.code, msg.message));
    if (msg.type === 'table') view = msg;
    if (msg.type === 'replay') {
      replay?.stop();
      replay = createReplay(msg, render);
    }
    if (msg.type === 'roomClosed' || msg.type === 'left') {
      view = null;
      closeReplay();
      toast('La stanza è stata chiusa.');
    }
    if (msg.type === 'error' && msg.code === 'invalid_session') view = null;
    render();
  },
});

function toast(text) {
  $toast.textContent = text;
  $toast.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => ($toast.hidden = true), 4000);
}

$app.addEventListener('submit', (ev) => {
  ev.preventDefault();
  client.send({
    type: 'watchRoom',
    code: document.getElementById('t-code').value,
    password: debugMode ? 'prova' : document.getElementById('t-pw').value,
  });
});
$app.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]');
  if (!el) return;
  if (el.dataset.act === 'theme') {
    applyTheme(el.dataset.v);
    formShown = false;
    render();
  }
  if (el.dataset.act === 'history') {
    try {
      localStorage.setItem(HISTORY_KEY, showHistory() ? '0' : '1');
    } catch {
      /* niente */
    }
    render();
  }
  if (el.dataset.act === 'resume') client.resume(savedSession('device', 'secretParlament.table'));
  const rpAct = {
    replayOpen: () => client.send({ type: 'getReplay' }),
    rpClose: () => closeReplay(),
    rpPrev: () => replay?.step(-1),
    rpNext: () => replay?.step(1),
    rpFirst: () => replay?.go(0),
    rpLast: () => replay?.go(Infinity),
    rpRoundPrev: () => replay?.round(-1),
    rpRoundNext: () => replay?.round(1),
    rpAuto: () => replay?.toggleAuto(),
  }[el.dataset.act];
  if (rpAct) rpAct();
  if (el.dataset.act === 'unwatch') client.send({ type: 'unwatch' });
  if (el.dataset.act === 'fullscreen') document.documentElement.requestFullscreen?.();
});

function closeReplay() {
  replay?.stop();
  replay = null;
  render();
}
bindReplayInput($app, () => replay);

function render() {
  // Il replay esiste solo a partita finita: se la stanza riparte, si chiude da solo.
  if (replay && view?.room?.status !== 'finished') {
    replay.stop();
    replay = null;
  }
  if (replay) {
    formShown = false;
    $app.innerHTML = replayHtml(replay, view.room);
    return;
  }
  if (!view) {
    if (formShown) return; // non cancellare ciò che si sta scrivendo
    formShown = true;
    $app.innerHTML = entry();
    return;
  }
  formShown = false;
  $app.innerHTML = view.game ? gameView() : lobbyView();
  fitToScreen();
}

/** Sui monitor/TV larghi tutta la plancia deve stare in una schermata: se è più alta della finestra la rimpicciolisco. */
let fitKey = '';
let fitScale = 1;
function fitToScreen(force = false) {
  const el = $app.firstElementChild;
  if (!el) return;
  // La scala si ricalcola solo quando cambia la finestra o la struttura (numero di giocatori,
  // storico sì/no): durante il turno resta fissa, così le proporzioni non si muovono.
  const key = [window.innerWidth, window.innerHeight, view?.game?.players.length ?? 0, view?.room?.status, showHistory()].join('|');
  if (!force && key === fitKey) {
    applyScale(el, fitScale);
    return;
  }
  fitKey = key;
  el.style.zoom = '';
  el.style.minHeight = '';
  fitScale = 1;
  if (window.innerWidth < 1000) return;
  el.style.minHeight = '0';
  let scale = 1;
  // Rimpicciolire allarga il layout (e può cambiarne l'altezza): rifaccio il conto un paio di volte.
  for (let i = 0; i < 4; i++) {
    const need = el.getBoundingClientRect().height;
    if (need <= window.innerHeight + 1) break;
    scale = Math.max(0.5, scale * (window.innerHeight / need) * 0.99);
    el.style.zoom = String(scale);
  }
  fitScale = scale;
  applyScale(el, scale);
}
function applyScale(el, scale) {
  if (window.innerWidth < 1000) return;
  el.style.zoom = scale < 0.995 ? String(scale) : '';
  el.style.minHeight = `${window.innerHeight / scale}px`;
}
let fitTimer = null;
const refit = () => {
  clearTimeout(fitTimer);
  fitTimer = setTimeout(() => fitToScreen(true), 80);
};
window.addEventListener('resize', refit);
document.addEventListener('fullscreenchange', refit);

function entry() {
  const backup = savedSession('device', 'secretParlament.table');
  return `<main class="screen screen-entry">
    <header class="hero">
      <div class="eyebrow">Plancia · tavolo</div>
      <h1 class="display">Secret Parliament</h1>
      <p class="lead">Mostra il tavolo su un PC, una TV o in condivisione schermo su Discord. Si vedono solo le informazioni pubbliche: niente ruoli e niente carte in mano.</p>
    </header>
    ${backup ? `<button type="button" class="btn btn-primary" data-act="resume">Riapri il tavolo della stanza ${esc(backup.code)}</button>` : ''}
    <form class="form" autocomplete="off">
      <div class="field"><label for="t-code">Codice stanza</label><input id="t-code" class="input-code" maxlength="4" autocapitalize="characters" spellcheck="false" required></div>
      ${debugMode ? '<p class="small">Modalità di prova: niente password da scrivere.</p>' : '<div class="field"><label for="t-pw">Password della stanza</label><input id="t-pw" type="password" required></div>'}
      <button type="submit" class="btn btn-primary">Apri il tavolo</button>
    </form>
    <footer class="foot">${themeSwitcher()}<p><a href="./">Torna all’app dei giocatori</a></p><p class="attrib">${ATTRIBUTION}</p></footer>
  </main>`;
}

function header(extra = '') {
  const { room, game } = view;
  const alive = game ? game.players.filter((p) => p.alive).length : 0;
  return `<header class="t-head">
    <div class="t-brand"><img class="brand-icon" src="icon.svg" alt="" width="40" height="40"><h1 class="display">Secret Parliament</h1><span class="label">Plancia · tavolo</span></div>
    <div class="t-info">
      <span class="label">Stanza</span><span class="code">${esc(room.code)}</span>
      ${game ? `<span class="chip">Turno ${game.round}</span><span class="small">${game.playerCount} giocatori, ${alive} in vita</span>` : ''}
      ${extra}
      ${conn !== 'open' ? '<span class="chip">Riconnessione…</span>' : ''}
      <button type="button" class="btn btn-ghost btn-sm" data-act="fullscreen">Schermo intero</button>
    </div>
  </header>`;
}

function setupStatus(p, room) {
  if (!p.connected && !room.debug) return 'offline';
  if (room.status === 'setup') return p.ack ? '✓ ha visto il ruolo' : 'sta guardando il ruolo…';
  return p.ready ? '✓ pronto' : 'sceglie il simbolo…';
}

function lobbyView() {
  const { room } = view;
  return `<main class="t-screen">
    ${header()}
    <section class="t-lobby">
      <div class="card">
        <div class="label">Codice della stanza</div>
        <div class="big-code t-code">${esc(room.code)}</div>
        <p class="lead">${room.status === 'setup' ? 'Ruoli distribuiti: ognuno guarda il proprio sul telefono e conferma. Poi l’host inizia la partita.' : 'Entrate dal telefono con questo codice e la password condivisa su Discord. Scegliete il simbolo e premete “Sono pronto”.'}</p>
      </div>
      <div class="card">
        <div class="card-head"><span class="label">${room.status === 'setup' ? 'Hanno visto il ruolo' : 'In sala d’attesa · pronti'}</span><span class="count">${room.status === 'setup' ? room.players.filter((p) => p.ack).length : room.players.filter((p) => p.ready).length} / ${room.players.length}</span></div>
        <div class="seats">${room.players
          .map(
            (p) => `<div class="seat ${p.connected ? '' : 'is-off'}">${avatar(room, p.id, true)}<b>${esc(p.name)}</b>
            <span class="small">${p.isHost ? 'host · ' : ''}${setupStatus(p, room)}</span></div>`,
          )
          .join('')}</div>
        <p class="small">${room.players.length < room.minPlayers ? `Servono almeno ${room.minPlayers} giocatori.` : 'L’host può avviare la partita.'}</p>
      </div>
    </section>
    <footer class="t-foot attrib">${ATTRIBUTION}</footer>
  </main>`;
}

function seats() {
  const { game, room } = view;
  const nameOf = makeNameOf(room);
  const connected = new Map(room.players.map((p) => [p.id, p.connected]));
  const ev = lastVotes(game);
  const stats = playerStats(game);
  return `<div class="seats">${game.players
    .map((p, i) => {
      const st = stats.get(p.id);
      const laws = st.laws.map((l) => `<span class="law law-${l}" title="${l === 'liberal' ? 'Liberale' : 'Fascista'}">${l === 'liberal' ? icon.liberal(11) : icon.fascist(11)}</span>`).join('');
      const plate = p.isPresident
        ? '<span class="plate plate-pres">Presidente</span>'
        : p.isChancellor
          ? '<span class="plate plate-canc">Cancelliere</span>'
          : p.isNominee
            ? '<span class="plate plate-nom">Candidato</span>'
            : '<span class="plate plate-none"></span>';
      const tags = [];
      if (!p.alive) tags.push(`<span class="badge badge-dead">${icon.skull(12)} giustiziato</span>`);
      else if (p.termLimited && game.phase === 'nomination') tags.push('<span class="badge badge-muted">non eleggibile</span>');
      if (p.investigated && !p.role) tags.push('<span class="badge badge-muted">indagato</span>');
      if (p.role) tags.push(`<span class="tag tag-${p.role === 'liberal' ? 'liberal' : 'fascist'}">${roleIcon(p.role, 13)} ${ROLE_NAME[p.role]}</span>`);
      if (connected.get(p.id) === false && p.alive && !room.debug) tags.push('<span class="badge badge-muted">offline</span>');
      let ballot = '';
      if (p.alive) {
        if (game.phase === 'election') ballot = miniBallot(p.hasVoted ? 'hidden' : 'open');
        else if (ev) ballot = miniBallot('open-result', ev.votes[p.id]);
      }
      return `<div class="seat-wrap ${p.alive ? '' : 'is-dead'}">${plate}
        <div class="seat ${p.isPresident || p.isChancellor ? 'is-gov' : ''}">
          <span class="seat-no" title="Ordine di turno">${i + 1}</span>
          <div class="seat-id">${avatar(room, p.id, true)}<b class="pl-name">${esc(nameOf(p.id))}</b><span class="badges">${tags.join('')}</span></div>
          ${ballot}
        </div>
        ${showHistory() ? `<div class="seat-stats" aria-label="Storico di ${esc(nameOf(p.id))}">
          <span class="stat"><span class="label">Leggi</span><span class="laws">${laws || '<i>–</i>'}</span></span>
          <span class="stat"><span class="label">Voti</span><span class="nw"><b>${st.ja}</b> Ja · <b>${st.nein}</b> No</span></span>
        </div>` : ''}</div>`;
    })
    .join('')}</div>`;
}

function nowPanel() {
  const { game, room } = view;
  if (game.phase === 'game_over') {
    const w = game.winner;
    return `<div class="card now winner winner-${w.party}"><div class="label">Fine partita</div>
      <h2 class="display">${roleIcon(w.party, 34)} Vincono i ${w.party === 'liberal' ? 'Liberali' : 'Fascisti'}</h2>
      <p class="lead">${WIN_REASON[w.reason]} Tutti i ruoli sono ora scoperti.</p>
      ${room.hasReplay ? '<button type="button" class="btn btn-primary btn-sm" data-act="replayOpen">Rivedi la partita turno per turno</button>' : ''}</div>`;
  }
  const s = publicStatus(game, room);
  const ev = lastVotes(game);
  let extra = '';
  if (ev && game.phase !== 'election') {
    const v = Object.values(ev.votes);
    const ja = v.filter(Boolean).length;
    extra = `<p class="small">Ultima votazione: Ja ${ja} · Nein ${v.length - ja}, governo ${ev.passed ? 'eletto' : 'bocciato'}.</p>`;
  }
  return `<div class="card now"><div class="label">Ora</div><h2 class="title">${s.title}</h2><p class="lead">${s.text}</p>${extra}</div>`;
}

function gameView() {
  const { game, room } = view;
  return `<main class="t-screen">
    ${header()}
    <section class="t-grid">
      <div class="t-main">
        <div class="t-boards">
          ${pileHtml('Scarti', game.discardCount, 'Scartate')}
          ${tableBoardsHtml(game)}
          ${pileHtml('Mazzo', game.deckCount, 'Pesca 3')}
        </div>
        ${seats()}
      </div>
      <aside class="t-side"><div class="t-side-in">
        ${nowPanel()}
        ${turnStrip(game, room)}
        <div class="card t-log"><div class="label">Cronologia</div>${logHtml(game, room, { limit: 30 })}</div>
        <p class="small">Vista pubblica: nessun ruolo e nessuna carta in mano.</p>
        ${themeSwitcher()}
        <button type="button" class="btn btn-ghost btn-sm" data-act="history" aria-pressed="${showHistory()}">Storico sotto i giocatori: ${showHistory() ? 'attivo' : 'disattivato'}</button>
      </div></aside>
    </section>
    <footer class="t-foot attrib">${ATTRIBUTION}</footer>
  </main>`;
}

fetch('config.json')
  .then((r) => r.json())
  .then((c) => {
    debugMode = Boolean(c.debug);
    if (!view) {
      formShown = false;
      render();
    }
  })
  .catch(() => {});
