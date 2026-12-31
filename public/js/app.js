// Interfaccia del telefono. Ogni messaggio `state` del server ridisegna la
// schermata; lo stato locale (`ui`) tiene solo scelte non ancora inviate
// (carta o giocatore selezionati, voto dato, ruolo già visto).

import { connect, savedSession, pickRandomMove } from '../client.js';
import { ATTRIBUTION, avatar, esc, lastVotes, logHtml, makeNameOf, pileHtml, playersHtml, policyCard, publicStatus, tableBoardsHtml, turnStrip } from './views.js';
import { GOAL, PARTY_NAME, POWER_HELP, POWER_NAME, ROLE_NAME, WIN_REASON, errorText, knowledgeText } from './i18n.js';
import { icon, roleIcon } from './icons.js';
import { bust, partySeal } from './art.js';
import { EMBLEMS, emblemLabel, seal } from './emblems.js';
import { applyTheme, themeSwitcher } from './theme.js';
import { forgetTabSession, takePending } from './pending.js';
import { buzz, keepAwake, turnKey } from './device.js';
import { GAME_TABS, isGameTab, revealData } from './phone.js';

import { bindReplayInput, createReplay, replayHandlers, replayHtml } from './replay.js';

const $app = document.getElementById('app');
const $toast = document.getElementById('toast');

let state = null; // ultimo messaggio `state`
let debugViews = null; // viste di tutti (solo host di una stanza di prova)
let config = { debug: false, createPasswordRequired: false };
let conn = 'connecting';
let lastScreen = '';
let botTimer = null;
const ui = {
  stats: null, // classifica tra amici (dal server)
  statsKey: null,
  tab: 'join', // ingresso: join | create
  pick: null, // giocatore selezionato (nomina, poteri)
  card: null, // carta selezionata
  holding: false, // tiene premuto per vedere il ruolo
  roleOpen: false, // finestra ruolo aperta
  gameTab: 'act', // scheda in partita sul telefono: act | board | people
  reveal: null, // rivelazione del voto da mostrare
  revealGame: null,
  revealSeen: null,
  menuOpen: false,
  notice: null, // messaggio (espulso, posto aperto altrove…)
  result: null, // risultato privato da mostrare (indagine, anteprima)
  seenKnowledge: 0, // quante informazioni private sono già state mostrate
  knowGame: null,
  autoBots: false,
  helpOpen: false,
  replay: null, // replay a fine partita (createReplay), solo dopo la fine
};

applyTheme();

// Arrivando dall'ingresso di Haraki: codice o nuova stanza già compilati.
let pending = takePending('parliament');
if (pending) forgetTabSession('secretParlament.session');

const client = connect({
  onStatus(s) {
    conn = s;
    if (s === 'open' && pending) {
      const msg = pending;
      pending = null;
      // dopo il ritorno di onStatus, quando il client è pronto a inviare
      setTimeout(() => send(msg));
    }
    render();
  },
  onMessage(msg) {
    switch (msg.type) {
      case 'error':
        toast(errorText(msg.code, msg.message));
        if (msg.code === 'invalid_session') state = null;
        break;
      case 'state':
        onState(msg);
        break;
      case 'stats':
        ui.stats = msg;
        break;
      case 'replay':
        ui.replay?.stop();
        ui.replay = createReplay(msg, () => render(true));
        break;
      case 'debugState':
        debugViews = msg.views;
        scheduleBots();
        break;
      case 'left':
        state = null;
        closeReplay();
        break;
      case 'kicked':
        state = null;
        ui.notice = 'L’host ti ha tolto dalla stanza.';
        break;
      case 'notice':
        toast(noticeText(msg));
        return;
      case 'replaced':
        state = null;
        ui.notice = 'Il tuo posto è stato aperto in un’altra scheda o su un altro dispositivo. Questa pagina si è scollegata.';
        break;
      default:
        return;
    }
    render();
  },
});

fetch('config.json')
  .then((r) => r.json())
  .then((c) => {
    config = c;
    render();
  })
  .catch(() => {});

// ------------------------------------------------------------------ stato

function onState(msg) {
  const prev = state;
  state = msg;
  ui.notice = null;
  const g = msg.game;
  // Le selezioni valgono solo per la fase in cui sono state fatte.
  if (g && (!prev?.game || prev.game.phase !== g.phase || prev.game.round !== g.round)) {
    ui.pick = null;
    ui.card = null;
  }
  // Nuove informazioni private importanti (indagine, anteprima): mostrale una volta.
  const k = g?.knowledge ?? [];
  const gameKey = g ? `${msg.room.code}:${msg.room.gameNumber}:${msg.you.id}` : null;
  if (gameKey !== ui.knowGame) {
    ui.knowGame = gameKey; // primo stato (anche dopo un ricaricamento): niente popup vecchi
  } else {
    for (let i = ui.seenKnowledge; i < k.length; i++) {
      if (k[i].type === 'investigation' || k[i].type === 'policy_peek') ui.result = k[i];
    }
  }
  ui.seenKnowledge = k.length;
  // Classifica: la chiedo entrando in sala d'attesa e a fine partita.
  const sk = `${msg.room.code}:${msg.room.gameNumber}:${msg.room.status}`;
  if ((msg.room.status === 'lobby' || msg.room.status === 'finished') && sk !== ui.statsKey) {
    ui.statsKey = sk;
    send({ type: 'getStats' });
  }
  // Extra del telefono: schermo acceso in partita, vibrazione quando tocca a te.
  keepAwake(msg.room.status === 'playing');
  const tk = turnKey(g, msg.you.id);
  if (tk && tk !== ui.buzzKey && (!prev?.game || turnKey(prev.game, msg.you.id) !== tk)) buzz();
  if (tk && tk !== ui.buzzKey) ui.gameTab = 'act'; // tocca a te: torna alla scheda Azione
  ui.buzzKey = tk;
  // Rivelazione del voto: una volta per votazione; al primo stato (o dopo un ricaricamento) niente.
  const rv = g ? revealData(g) : null;
  if (gameKey !== ui.revealGame) {
    ui.revealGame = gameKey;
    ui.revealSeen = rv?.key ?? null;
    ui.reveal = null;
  } else if (rv && rv.key !== ui.revealSeen) {
    ui.revealSeen = rv.key;
    ui.reveal = rv;
    clearTimeout(ui.revealTimer);
    ui.revealTimer = setTimeout(() => {
      ui.reveal = null;
      render();
    }, 9000);
  }
  scheduleBots();
}

function myVote() {
  // Il server non rimanda il proprio voto: lo ricordiamo noi finché la votazione è aperta.
  try {
    const v = sessionStorage.getItem(`secretParlament.vote.${state.room.code}.${state.room.gameNumber}.${state.game.round}`);
    return v === null ? undefined : v === 'ja';
  } catch {
    return undefined;
  }
}
function rememberVote(v) {
  try {
    sessionStorage.setItem(`secretParlament.vote.${state.room.code}.${state.room.gameNumber}.${state.game.round}`, v ? 'ja' : 'nein');
  } catch {
    /* niente */
  }
}

const roleSeenKey = () => `secretParlament.roleSeen.${state.room.code}.${state.room.gameNumber}.${state.you.id}`;
function roleSeen() {
  try {
    return sessionStorage.getItem(roleSeenKey()) === '1' || localStorage.getItem(roleSeenKey()) === '1';
  } catch {
    return true;
  }
}
function markRoleSeen() {
  try {
    sessionStorage.setItem(roleSeenKey(), '1');
    localStorage.setItem(roleSeenKey(), '1');
  } catch {
    /* niente */
  }
}

// ------------------------------------------------------------------ azioni

function send(msg) {
  client.send(msg);
}
const act = (action) => send({ type: 'action', action });

function noticeText(msg) {
  const name = state?.room ? makeNameOf(state.room)(msg.playerId) : '';
  if (msg.code === 'host_changed') return msg.playerId === state?.you?.id ? 'Ora sei tu l’host (il precedente era offline).' : `${name} è il nuovo host (il precedente era offline).`;
  return `Mossa automatica al posto di ${name}, che era offline.`;
}

function toast(text) {
  $toast.textContent = text;
  $toast.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => ($toast.hidden = true), 4000);
}

const val = (id) => document.getElementById(id)?.value ?? '';
// Con il server in modalità di prova la password non si scrive: vale sempre "prova".
const pw = () => (config.debug ? 'prova' : val('f-pw'));

const handlers = {
  tab: (el) => {
    ui.tab = el.dataset.v;
    render(true);
  },
  join: () => {
    rememberName(val('f-name'));
    send({ type: 'joinRoom', code: val('f-code'), password: pw(), name: val('f-name') });
  },
  create: () => {
    rememberName(val('f-name'));
    send({
      type: 'createRoom',
      name: val('f-name'),
      password: pw(),
      createPassword: val('f-admin'),
      debug: Boolean(document.getElementById('f-debug')?.checked),
    });
  },
  resume: () => {
    const s = savedSession('device');
    if (s) client.resume(s);
  },
  dismissNotice: () => {
    ui.notice = null;
    render(true);
  },
  start: () => send({ type: 'startGame' }),
  lobby: () => send({ type: 'returnToLobby' }),
  replayOpen: () => send({ type: 'getReplay' }),
  ...replayHandlers(() => ui.replay, () => closeReplay()),
  leave: () => {
    const go = () => {
      ui.menuOpen = false;
      send({ type: 'leave' });
    };
    if (state?.room.status !== 'playing') return go();
    ask({ title: 'Uscire dalla partita?', text: 'Il tuo posto resta: potrai rientrare con codice, password e lo stesso nome.', ok: 'Esci' }, go);
  },
  ready: () => send({ type: 'setReady', ready: !state.room.players.find((p) => p.id === state.you.id)?.ready }),
  confirmRole: () => send({ type: 'confirmRole' }),
  begin: () => send({ type: 'beginGame' }),
  backToLobby: () => {
    const playing = state.room.status === 'playing';
    ask({ title: 'Tornare alla sala d’attesa?', text: playing ? 'La partita in corso viene annullata. Si riparte dalla sala, con ruoli nuovi.' : 'I ruoli verranno rimescolati e distribuiti di nuovo.', ok: playing ? 'Annulla la partita' : 'Annulla e rimescola', danger: playing }, () => send({ type: 'returnToLobby' }));
  },
  // Regola della casa: tocca due giocatori; il secondo tocco conferma la coppia, un altro tocco la annulla.
  pairToggle: (el) => {
    const id = el.dataset.id;
    const pair = state.sameParty ?? [];
    if (pair.includes(id)) {
      ui.pairPick = null;
      return send({ type: 'setSameParty', playerIds: [] });
    }
    if (pair.length === 2) ui.pairPick = null;
    if (!ui.pairPick || ui.pairPick === id) {
      ui.pairPick = ui.pairPick === id ? null : id;
      return render(true);
    }
    const first = ui.pairPick;
    ui.pairPick = null;
    send({ type: 'setSameParty', playerIds: [first, id] });
  },
  emblem: (el) => send({ type: 'setEmblem', emblem: el.dataset.e }),
  force: (el) => {
    const id = el.dataset.id;
    const name = makeNameOf(state.room)(id);
    const setup = state.room.status === 'setup';
    ask(
      {
        title: setup ? `Saltare ${name}?` : `Giocare al posto di ${name}?`,
        text: setup
          ? 'Non aspettiamo più che veda il ruolo: lo vedrà quando rientra.'
          : 'Il server gioca una mossa neutra: voto Nein, carte scelte a caso, nessun veto. Nessuna informazione segreta viene rivelata. Tutti vedranno l’avviso.',
        ok: 'Procedi',
        who: id,
      },
      () => send({ type: 'forceMove', playerId: id }),
    );
  },
  kick: (el) => {
    const name = makeNameOf(state.room)(el.dataset.id);
    const id = el.dataset.id;
    ask({ title: `Togliere ${name}?`, text: 'Lascerà la stanza. Potrà rientrare con codice e password.', ok: 'Togli dalla stanza', danger: true, who: id }, () => send({ type: 'kick', playerId: id }));
  },
  copyCode: async () => {
    const text = `Stanza ${state.room.code} – ${location.origin}${location.pathname}`;
    try {
      await navigator.clipboard.writeText(text);
      toast('Copiato: incollalo su Discord insieme alla password.');
    } catch {
      toast(text);
    }
  },
  pick: (el) => {
    ui.pick = ui.pick === el.dataset.id ? null : el.dataset.id;
    render();
  },
  card: (el) => {
    const i = Number(el.dataset.i);
    ui.card = ui.card === i ? null : i;
    render();
  },
  nominate: () => ui.pick && act({ type: 'nominate', targetId: ui.pick }),
  vote: (el) => {
    const v = el.dataset.v === 'ja';
    rememberVote(v);
    act({ type: 'vote', vote: v });
    render();
  },
  discard: () => ui.card !== null && act({ type: 'presidentDiscard', cardIndex: ui.card }),
  enact: () => ui.card !== null && act({ type: 'chancellorEnact', cardIndex: ui.card }),
  veto: () =>
    ask({ title: 'Proporre il veto?', text: 'Se il Presidente accetta, entrambe le carte vengono scartate e il tracciato dei governi falliti avanza di uno.', ok: 'Proponi il veto', icon: 'veto' }, () => act({ type: 'proposeVeto' })),
  vetoYes: () => act({ type: 'vetoResponse', accept: true }),
  vetoNo: () => act({ type: 'vetoResponse', accept: false }),
  power: (el) => {
    const type = el.dataset.type;
    if (type === 'policyPeek') return act({ type });
    if (!ui.pick) return;
    const targetId = ui.pick;
    if (type === 'execute') {
      return ask(
        { title: `Giustiziare ${makeNameOf(state.room)(targetId)}?`, text: 'Non si torna indietro: il giocatore esce dalla partita. Se era Hitler, vincono i Liberali.', ok: 'Giustizia', danger: true, icon: 'execution', who: targetId },
        () => act({ type, targetId }),
      );
    }
    act({ type, targetId });
  },
  askOk: () => {
    const fn = askFn;
    ui.ask = null;
    askFn = null;
    render(true);
    fn?.();
  },
  askNo: () => {
    ui.ask = null;
    askFn = null;
    render(true);
  },
  gameTab: (el) => {
    if (!isGameTab(el.dataset.t)) return;
    ui.gameTab = el.dataset.t;
    render();
    window.scrollTo(0, 0);
  },
  revealClose: () => {
    clearTimeout(ui.revealTimer);
    ui.reveal = null;
    render();
  },
  roleOpen: () => {
    ui.roleOpen = true;
    ui.menuOpen = false;
    render();
  },
  roleClose: () => {
    ui.roleOpen = false;
    ui.holding = false;
    markRoleSeen();
    render();
  },
  resultClose: () => {
    ui.result = null;
    render();
  },
  menu: () => {
    ui.menuOpen = !ui.menuOpen;
    render();
  },
  theme: (el) => {
    applyTheme(el.dataset.v);
    render();
  },
  botsAdd: () => {
    const missing = Math.max(0, 7 - state.room.players.length) || 1;
    send({ type: 'debugAddPlayers', count: missing });
  },
  botsAuto: () => {
    ui.autoBots = !ui.autoBots;
    scheduleBots();
    render();
  },
};

function closeReplay() {
  ui.replay?.stop();
  ui.replay = null;
  render(true);
}
bindReplayInput($app, () => ui.replay);

$app.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const h = handlers[el.dataset.act];
  if (h) {
    ev.preventDefault();
    h(el);
  }
});
// Ricorda se la spiegazione del turno è aperta (il ridisegno la richiuderebbe).
$app.addEventListener(
  'toggle',
  (ev) => {
    if (ev.target.matches?.('.turn details')) ui.helpOpen = ev.target.open;
  },
  true,
);
$app.addEventListener('submit', (ev) => {
  ev.preventDefault();
  const h = handlers[ev.target.dataset.submit];
  if (h) h(ev.target);
});

// Tieni premuto per vedere il ruolo: visibile solo mentre il dito è appoggiato.
function setHolding(on) {
  if (ui.holding === on) return;
  ui.holding = on;
  document.querySelectorAll('[data-reveal]').forEach((el) => el.classList.toggle('is-revealed', on));
}
$app.addEventListener('pointerdown', (ev) => {
  if (ev.target.closest('[data-hold]')) {
    ev.preventDefault();
    setHolding(true);
  }
});
for (const t of ['pointerup', 'pointercancel', 'pointerleave', 'blur']) window.addEventListener(t, () => setHolding(false));
$app.addEventListener('contextmenu', (ev) => ev.target.closest('[data-hold]') && ev.preventDefault());
$app.addEventListener('keydown', (ev) => {
  if ((ev.key === ' ' || ev.key === 'Enter') && ev.target.closest('[data-hold]')) {
    ev.preventDefault();
    setHolding(true);
  }
});
$app.addEventListener('keyup', (ev) => {
  if (ev.target.closest('[data-hold]')) setHolding(false);
});
document.addEventListener('visibilitychange', () => setHolding(false));

// Modalità di prova: l'host può far giocare da soli i posti finti.
function scheduleBots() {
  clearTimeout(botTimer);
  if (!ui.autoBots || !debugViews || state?.room.status !== 'playing') return;
  botTimer = setTimeout(() => {
    const pick = pickRandomMove(debugViews, state.you.id);
    if (pick) send({ type: 'debugAs', playerId: pick.playerId, action: pick.action });
  }, 700);
}

function rememberName(n) {
  try {
    localStorage.setItem('secretParlament.name', n);
  } catch {
    /* niente */
  }
}
function lastName() {
  try {
    return localStorage.getItem('secretParlament.name') ?? '';
  } catch {
    return '';
  }
}

// ------------------------------------------------------------------ conferme

// Conferma dentro l'app (al posto della finestra del browser), nello stile del gioco.
let askFn = null;
function ask(opts, fn) {
  ui.ask = opts;
  askFn = fn;
  render(true);
}

function askOverlay() {
  const a = ui.ask;
  const pic = a.who && state ? avatar(state.room, a.who, true) : a.icon ? `<span class="ask-ico">${icon[a.icon](44)}</span>` : '';
  return `<div class="overlay overlay-ask" role="dialog" aria-modal="true" aria-label="${esc(a.title)}">
    <div class="sheet sheet-ask ${a.danger ? 'is-danger' : ''}">
      ${pic ? `<div class="ask-pic">${pic}</div>` : ''}
      <h2 class="title">${esc(a.title)}</h2>
      <p>${esc(a.text)}</p>
      <div class="ask-actions">
        <button type="button" class="btn btn-ghost" data-act="askNo">Annulla</button>
        <button type="button" class="btn ${a.danger ? 'btn-danger' : 'btn-primary'}" data-act="askOk">${esc(a.ok)}</button>
      </div>
    </div>
  </div>`;
}

// ------------------------------------------------------------------ render

function render(force = false) {
  const screen = !state ? `entry:${ui.tab}:${config.createPasswordRequired}:${config.debug}:${ui.notice ?? ''}` : 'room';
  // Non ridisegnare il modulo d'ingresso mentre si scrive.
  if (!state && screen === lastScreen && !force) {
    document.getElementById('conn-line')?.replaceWith(connLine());
    return;
  }
  lastScreen = screen;
  const scrollY = window.scrollY;
  // Il replay esiste solo a partita finita: se la stanza torna in sala o riparte, si chiude da solo.
  if (ui.replay && state?.room.status !== 'finished') {
    ui.replay.stop();
    ui.replay = null;
  }
  $app.innerHTML = ui.replay ? replayHtml(ui.replay, state.room) : (state ? roomScreen() : entryScreen()) + (ui.ask ? askOverlay() : '');
  if (state) window.scrollTo(0, scrollY);
  if (ui.reveal) ui.reveal.played = true; // le animazioni partono una volta sola, non a ogni ridisegno
  if (ui.holding) document.querySelectorAll('[data-reveal]').forEach((el) => el.classList.add('is-revealed'));
}

function connLine() {
  const el = document.createElement('div');
  el.id = 'conn-line';
  el.className = `conn conn-${conn}`;
  el.textContent = { connecting: 'Connessione…', open: '', closed: 'Connessione persa, riprovo…' }[conn];
  el.hidden = conn === 'open';
  return el;
}
function connHtml() {
  return connLine().outerHTML;
}

function field(id, label, { type = 'text', value = '', hint = '', attrs = '' } = {}) {
  return `<div class="field"><label for="${id}">${label}</label>
    <input id="${id}" type="${type}" value="${esc(value)}" ${attrs}>${hint ? `<div class="hint">${hint}</div>` : ''}</div>`;
}

function entryScreen() {
  const backup = savedSession('device');
  const join = ui.tab === 'join';
  return `<main class="screen screen-entry">
    ${connHtml()}
    <header class="hero">
      <img class="hero-icon" src="icon.svg" alt="" width="56" height="56">
      <div class="eyebrow">Partita tra amici</div>
      <h1 class="display">Secret Parliament</h1>
      <p class="lead">${join ? 'Inserisci il codice della stanza e la password che l’host ha condiviso su Discord.' : 'Crea una stanza, poi condividi codice e password su Discord.'}</p>
    </header>
    ${ui.notice ? `<div class="notice" role="status"><p>${esc(ui.notice)}</p><button type="button" class="btn btn-ghost btn-sm" data-act="dismissNotice">Ok</button></div>` : ''}
    ${backup ? `<button type="button" class="btn btn-primary" data-act="resume">Riprendi il tuo posto nella stanza ${esc(backup.code)}</button>` : ''}
    <div class="seg" role="tablist">
      <button type="button" role="tab" aria-selected="${join}" class="${join ? 'is-on' : ''}" data-act="tab" data-v="join">Entra</button>
      <button type="button" role="tab" aria-selected="${!join}" class="${!join ? 'is-on' : ''}" data-act="tab" data-v="create">Crea stanza</button>
    </div>
    <form class="form" data-submit="${join ? 'join' : 'create'}" autocomplete="off">
      ${join ? field('f-code', 'Codice stanza', { hint: '4 lettere', attrs: 'class="input-code" maxlength="4" autocapitalize="characters" spellcheck="false" required' }) : ''}
      ${field('f-name', 'Il tuo nome', { value: lastName(), attrs: 'maxlength="20" autocomplete="nickname" required' })}
      ${config.debug ? '<p class="small">Modalità di prova: niente password da scrivere (è “prova”).</p>' : field('f-pw', 'Password della stanza', { type: 'password', hint: join ? '' : 'Almeno 3 caratteri. La dirai agli amici su Discord.', attrs: 'minlength="3" maxlength="64" required' })}
      ${!join && config.createPasswordRequired ? field('f-admin', 'Password per creare stanze', { type: 'password', hint: 'Impostata da chi gestisce il server.' }) : ''}
      ${!join && config.debug ? '<label class="check"><input id="f-debug" type="checkbox" checked> Stanza di prova (puoi aggiungere giocatori finti e vedere tutto)</label>' : ''}
      <div class="actions">
        <button type="submit" class="btn btn-primary">${join ? 'Entra nella stanza' : 'Crea la stanza'}</button>
      </div>
    </form>
    <footer class="foot">
      ${themeSwitcher()}
      <p><a href="./">← Tutti i giochi di Haraki</a></p>
      <p><a href="tavolo.html">${icon.screen(16)} Apri il tavolo su PC o TV</a>${config.debug ? ` · <a href="debug.html">Modalità di prova</a>` : ''}</p>
      <p class="attrib">${ATTRIBUTION}</p>
    </footer>
  </main>`;
}

function topBar(extra = '') {
  const { room, game } = state;
  return `<header class="topbar">
    <div class="topbar-left"><img class="brand-icon" src="icon.svg" alt="" width="28" height="28"><span class="brand">Secret Parliament</span><span class="label">Stanza</span><span class="code">${esc(room.code)}</span></div>
    <div class="topbar-right">
      ${extra}
      ${game ? `<span class="chip">Turno ${game.round}</span>` : ''}
      ${game?.you ? `<button type="button" class="btn btn-ghost btn-sm" data-act="roleOpen">${icon.eye(16)} Ruolo</button>` : ''}
      <button type="button" class="btn btn-ghost btn-icon" data-act="menu" aria-label="Menu" aria-expanded="${ui.menuOpen}">${icon.menu(18)}</button>
    </div>
  </header>
  ${ui.menuOpen ? menuHtml() : ''}
  ${connHtml()}`;
}

function menuHtml() {
  return `<div class="menu" role="menu">
    ${themeSwitcher()}
    <a class="btn btn-ghost" href="tavolo.html" target="_blank" rel="noopener">${icon.screen(16)} Apri il tavolo (PC/TV)</a>
    <button type="button" class="btn btn-ghost" data-act="leave">Esci dalla stanza</button>
    <p class="attrib">${ATTRIBUTION}</p>
  </div>`;
}

function roomScreen() {
  const { room, game } = state;
  if (room.status === 'lobby' || !game) return lobbyScreen();
  if (room.status === 'setup') return setupScreen();
  return gameScreen();
}

function debugTools() {
  const { room, you } = state;
  if (!room.debug || !you.isHost) return '';
  return `<div class="card card-debug">
    <div class="label">Modalità di prova</div>
    <p class="small">I posti “Prova” non hanno un telefono: ${room.status === 'lobby' ? 'aggiungili qui,' : ''} lasciali giocare a caso oppure muovili dalla <a href="debug.html">pagina di prova</a>.</p>
    <div class="row">
      ${room.status === 'lobby' ? '<button type="button" class="btn btn-ghost btn-sm" data-act="botsAdd">Aggiungi giocatori di prova</button>' : ''}
      <button type="button" class="btn btn-ghost btn-sm" data-act="botsAuto" aria-pressed="${ui.autoBots}">${ui.autoBots ? 'Ferma' : 'Fai giocare'} gli altri</button>
    </div>
  </div>`;
}

/** Regola della casa, visibile solo all'host: due giocatori nello stesso partito (fazione casuale). */
function houseRuleCard() {
  const { room, you } = state;
  if (!you.isHost) return '';
  const pair = state.sameParty ?? [];
  const nameOf = makeNameOf(room);
  const picked = pair.length ? pair : ui.pairPick ? [ui.pairPick] : [];
  const buttons = room.players
    .map((p) => `<button type="button" class="btn btn-sm ${picked.includes(p.id) ? 'btn-primary' : 'btn-ghost'}" data-act="pairToggle" data-id="${esc(p.id)}" aria-pressed="${picked.includes(p.id)}">${esc(p.name)}</button>`)
    .join(' ');
  const text = pair.length
    ? `${esc(nameOf(pair[0]))} e ${esc(nameOf(pair[1]))} finiranno nello stesso partito. Il partito resta casuale e nessuno lo saprà, a parte te. Tocca uno dei due per annullare.`
    : 'Facoltativa. Tocca due giocatori: finiranno nello stesso partito (Liberali o Fascisti, a sorte). Gli altri ruoli restano casuali.';
  return `<div class="card">
    <div class="card-head"><span class="label">Regola della casa</span></div>
    <p class="small">${text}</p>
    <div class="row-wrap">${buttons}</div>
  </div>`;
}

function lobbyScreen() {
  const { room, you } = state;
  const n = room.players.length;
  const canStart = n >= room.minPlayers && n <= room.maxPlayers && room.players.every((p) => p.ready);
  const me = room.players.find((p) => p.id === you.id);
  const waiting = room.players.filter((p) => !p.ready).length;
  const rows = room.players
    .map(
      (p) => `<li class="pl ${p.connected ? '' : 'is-off'} ${p.id === you.id ? 'is-me' : ''}">
      ${avatar(room, p.id)}
      <span class="pl-main"><span class="pl-name">${esc(p.name)}${p.id === you.id ? ' <small>(tu)</small>' : ''}</span>
      <span class="badges">${p.isHost ? `<span class="badge">${icon.star(12)} host</span>` : ''}${p.ready ? `<span class="badge badge-strong">${icon.check(12)} pronto</span>` : '<span class="badge badge-muted">sceglie…</span>'}${p.connected ? '' : '<span class="badge badge-muted">offline</span>'}</span></span>
      ${you.isHost && p.id !== you.id ? `<button type="button" class="btn btn-ghost btn-sm" data-act="kick" data-id="${esc(p.id)}" aria-label="Togli ${esc(p.name)}">${icon.close(14)}</button>` : ''}
    </li>`,
    )
    .join('');
  return `<main class="screen screen-wide screen-lobby">
    ${topBar()}
    <section class="stack">
      <h1 class="title">Sala d’attesa</h1>
      <div class="card code-card">
        <div class="label">Codice della stanza</div>
        <div class="big-code">${esc(room.code)}</div>
        <p class="small">Condividi codice e password su Discord. Servono da ${room.minPlayers} a ${room.maxPlayers} giocatori.</p>
        <button type="button" class="btn btn-ghost btn-sm" data-act="copyCode">${icon.copy(14)} Copia codice e link</button>
      </div>
      ${debugTools()}
      <div class="card">
        <div class="card-head"><span class="label">Giocatori</span><span class="count">${n} / ${room.maxPlayers}</span></div>
        <ol class="players">${rows}</ol>
      </div>
      ${houseRuleCard()}
      ${statsCard()}
      <div class="card card-emblems">
        <div class="card-head"><span class="label">Il tuo simbolo</span></div>
        <div class="emblems">${EMBLEMS.map((e) => {
          const owner = room.players.find((p) => p.emblem === e);
          const mine = owner?.id === you.id;
          return `<button type="button" class="emblem ${mine ? 'is-on' : ''}" data-act="emblem" data-e="${e}" ${owner && !mine ? 'disabled' : ''} aria-pressed="${mine}" aria-label="${emblemLabel(e)}">${seal(e, { large: true })}<span>${emblemLabel(e)}</span></button>`;
        }).join('')}</div>
      </div>
    </section>
    <div class="bottom">
      <button type="button" class="btn ${me?.ready ? 'btn-ghost' : 'btn-primary'}" data-act="ready">${me?.ready ? 'Non sono pronto (modifica)' : 'Sono pronto'}</button>
      ${
        you.isHost
          ? `<button type="button" class="btn btn-primary" data-act="start" ${canStart ? '' : 'disabled'}>Distribuisci i ruoli</button>
             <p class="small center">${n < room.minPlayers ? `Mancano ${room.minPlayers - n} giocatori.` : waiting ? `Aspetta ${waiting} ${waiting === 1 ? 'giocatore' : 'giocatori'}: devono scegliere il simbolo e premere “Sono pronto”.` : `Si gioca in ${n}: ruoli e mazzo vengono mescolati.`}</p>`
          : `<p class="small center">${me?.ready ? 'Aspetta che tutti siano pronti e che l’host distribuisca i ruoli.' : 'Scegli il tuo simbolo e premi “Sono pronto”.'}</p>`
      }
    </div>
  </main>`;
}

/** Passo 2: ruolo e partito segreti; ognuno conferma di averli visti, poi l'host inizia. */
function setupScreen() {
  const { room, you } = state;
  const me = room.players.find((p) => p.id === you.id);
  const done = room.players.filter((p) => p.ack).length;
  const all = done === room.players.length;
  const list = room.players
    .map((p) => `<li class="pl">${avatar(room, p.id)}<span class="pl-main"><span class="pl-name">${esc(p.name)}</span></span>${p.ack ? `<span class="badge badge-strong">${icon.check(12)} ha visto</span>` : `<span class="badge badge-muted">${p.connected ? 'non ancora' : 'offline'}</span>`}${state.you.isHost && p.canForce && !p.ack ? `<button type="button" class="btn btn-ghost btn-sm" data-act="force" data-id="${esc(p.id)}">Salta</button>` : ''}</li>`)
    .join('');
  return `<main class="screen screen-wide screen-setup">
    ${topBar()}
    <section class="stack">
      <h1 class="title">Il tuo ruolo</h1>
      <div class="stack">${roleCard()}</div>
      <div class="card">
        <div class="card-head"><span class="label">Hanno visto il ruolo</span><span class="count">${done} / ${room.players.length}</span></div>
        <ol class="players">${list}</ol>
      </div>
    </section>
    <div class="bottom">
      <button type="button" class="btn ${me?.ack ? 'btn-ghost' : 'btn-primary'}" data-act="confirmRole" ${me?.ack ? 'disabled' : ''}>${me?.ack ? 'Confermato' : 'Ho visto il mio ruolo'}</button>
      ${
        you.isHost
          ? `<button type="button" class="btn btn-primary" data-act="begin" ${all ? '' : 'disabled'}>Inizia la partita</button>
             <button type="button" class="btn btn-ghost btn-sm" data-act="backToLobby">Annulla e rimescola</button>`
          : `<p class="small center">${all ? 'Aspetta che l’host inizi la partita.' : 'Aspetta che tutti abbiano visto il proprio ruolo.'}</p>`
      }
    </div>
  </main>`;
}

function knownList() {
  const { game, room, you } = state;
  const nameOf = makeNameOf(room);
  const others = game.players.filter((p) => p.role && p.id !== you.id);
  const me = game.you.role;
  let note = '';
  if (me === 'liberal') note = 'I Liberali non sanno chi sono gli altri. Fidati con prudenza.';
  else if (me === 'hitler' && game.playerCount >= 7) note = `Con ${game.playerCount} giocatori Hitler non sa chi sono i Fascisti. Loro sanno chi sei tu.`;
  else if (me === 'fascist' && game.playerCount >= 7) note = `Con ${game.playerCount} giocatori Hitler non sa chi sono i Fascisti.`;
  else if (game.playerCount <= 6) note = `Con ${game.playerCount} giocatori Hitler e il Fascista si conoscono.`;
  const rows = others
    .map(
      (p) => `<li class="pl">${avatar(room, p.id)}<span class="pl-main"><span class="pl-name">${esc(nameOf(p.id))}</span></span>
      <span class="tag tag-${p.role === 'liberal' ? 'liberal' : 'fascist'}">${roleIcon(p.role, 13)} ${ROLE_NAME[p.role]}</span></li>`,
    )
    .join('');
  return `${rows ? `<div class="label">Chi conosci</div><ol class="players">${rows}</ol>` : ''}<p class="small">${note}</p>`;
}

function roleCard() {
  const { game } = state;
  const role = game.you.role;
  const party = game.you.party;
  return `<div class="dossier ${ui.holding ? 'is-revealed' : ''}" data-reveal>
    <div class="dossier-head"><span class="label">Fascicolo riservato</span><span class="label">${esc(state.you.name)}</span></div>
    <div class="dossier-cover">
      ${icon.eye(36)}
      <p>Il ruolo è nascosto.<br>Tieni premuto il pulsante qui sotto, coprendo lo schermo agli altri.</p>
    </div>
    <div class="dossier-body role-${role}">
      <div class="label">Il tuo ruolo segreto</div>
      <div class="role-portrait role-portrait-${role}">${bust(role)}</div>
      <div class="role-name">${roleIcon(role, 40)} ${ROLE_NAME[role]}</div>
      <div class="role-party">${partySeal(party)}<div class="stamp stamp-${party}">${PARTY_NAME[party]}</div></div>
      <p>${GOAL[role]}</p>
      ${knownList()}
    </div>
  </div>
  <button type="button" class="btn btn-ghost btn-hold" data-hold>${icon.eye(18)} Tieni premuto per vedere</button>`;
}

function roleOverlay() {
  return `<div class="overlay" role="dialog" aria-modal="true" aria-label="Il tuo ruolo">
    <div class="sheet">
      ${roleCard()}
      <button type="button" class="btn btn-primary" data-act="roleClose">Chiudi</button>
    </div>
  </div>`;
}

function resultOverlay() {
  const nameOf = (id) => esc(makeNameOf(state.room)(id));
  const r = ui.result;
  let body = '';
  if (r.type === 'investigation') {
    body = `<div class="label">Indagine riservata</div>
      <h2 class="title">${nameOf(r.targetId)}</h2>
      <div class="stamp stamp-${r.party} stamp-big">${roleIcon(r.party, 22)} ${PARTY_NAME[r.party]}</div>
      <p class="small">Solo tu lo sai. Puoi dirlo agli altri su Discord, o mentire.</p>`;
  } else {
    body = `<div class="label">Anteprima riservata</div>
      <h2 class="title">Prime 3 carte del mazzo</h2>
      <div class="cards cards-static">${r.cards.map((c) => policyCard(c, { action: 'none', index: 0 })).join('')}</div>
      <p class="small">In quest’ordine, la prima è quella in cima. Solo tu le hai viste.</p>`;
  }
  return `<div class="overlay" role="dialog" aria-modal="true"><div class="sheet">${body}
    <button type="button" class="btn btn-primary" data-act="resultClose">Ho visto</button></div></div>`;
}

function gameScreen() {
  const { room, game } = state;
  const me = game.you;
  return `<main class="screen screen-game">
    ${topBar()}
    <section class="stack game-cols" data-tab="${ui.gameTab}">
      <div class="col col-act">
        ${me && !me.alive && game.phase !== 'game_over' ? `<div class="notice notice-dead">${icon.skull(18)} <p>Sei stato giustiziato: non puoi più votare né parlare del tuo ruolo. Puoi seguire la partita.</p></div>` : ''}
        ${phasePanel()}
        ${turnStrip(game, room, { youId: state.you.id, open: ui.helpOpen, hostActions: state.you.isHost })}
        ${privateNotes()}
        ${debugTools()}
      </div>
      <div class="col col-info">
        <div class="col col-board">${plancePhoneHtml(game)}</div>
        <div class="col col-people">
        ${
          game.phase === 'game_over'
            ? ''
            : `<div class="card">
          <div class="card-head"><span class="label">Giocatori · ordine di turno</span></div>
          ${playersHtml(game, room, { youId: state.you.id })}
        </div>`
        }
        <details class="card">
          <summary class="label">Cronologia</summary>
          ${logHtml(game, room)}
        </details>
        </div>
      </div>
    </section>
    ${gameTabBar()}
    ${ui.reveal ? revealOverlay() : ''}
    ${ui.roleOpen ? roleOverlay() : ''}
    ${ui.result ? resultOverlay() : ''}
  </main>`;
}

/** Plancia da tavolo (lastre blu e rossa, articoli, poteri, tracciato) con mazzo e scarti, adattata al telefono. */
function plancePhoneHtml(game) {
  return `<div class="phone-plance">
    ${tableBoardsHtml(game)}
    <div class="phone-piles">${pileHtml('Scarti', game.discardCount, 'Scartate')}${pileHtml('Mazzo', game.deckCount, 'Pesca 3')}</div>
  </div>`;
}

function gameTabBar() {
  const mine = isMyTurnNow();
  return `<nav class="gametabs" aria-label="Schede">${GAME_TABS.map(
    (t) => `<button type="button" class="gametab ${ui.gameTab === t.id ? 'is-on' : ''}" data-act="gameTab" data-t="${t.id}" ${ui.gameTab === t.id ? 'aria-current="page"' : ''}>${t.label}${t.id === 'act' && mine && ui.gameTab !== 'act' ? '<span class="gametab-dot" aria-label="tocca a te"></span>' : ''}</button>`,
  ).join('')}</nav>`;
}

function isMyTurnNow() {
  return !!turnKey(state.game, state.you.id);
}

function revealOverlay() {
  const r = ui.reveal;
  const nameOf = makeNameOf(state.room);
  const ballots = r.votes
    .map(
      (v, i) => `<div class="rv" style="--d:${(0.35 + i * 0.5).toFixed(2)}s"><div class="rv-card"><span class="rv-back">?</span><span class="rv-front rv-${v.vote ? 'ja' : 'nein'}">${v.vote ? 'Ja!' : 'Nein'}</span></div><span class="rv-name">${esc(nameOf(v.id))}</span></div>`,
    )
    .join('');
  const end = (0.35 + r.votes.length * 0.5 + 0.2).toFixed(2);
  return `<div class="overlay overlay-reveal ${r.played ? 'is-done' : ''}" role="dialog" aria-modal="true" aria-label="Risultato del voto" data-act="revealClose"><div class="sheet sheet-reveal">
    <div class="label">Votazione conclusa</div>
    <p class="small">${esc(nameOf(r.presidentId))} + ${esc(nameOf(r.nomineeId))}</p>
    <div class="rv-grid">${ballots}</div>
    <div class="rv-verdict rv-verdict-${r.passed ? 'yes' : 'no'}" style="--d:${end}s"><b>${r.passed ? 'Governo eletto' : 'Governo bocciato'}</b><span>${r.ja} Ja · ${r.nein} Nein</span></div>
    <button type="button" class="btn btn-primary" data-act="revealClose">Continua</button>
  </div></div>`;
}

function privateNotes() {
  const { game, room } = state;
  const k = game.knowledge ?? [];
  if (!k.length) return '';
  const nameOf = (id) => esc(makeNameOf(room)(id));
  return `<details class="card">
    <summary class="label">Le tue informazioni riservate (${k.length})</summary>
    <ol class="notes">${k
      .slice()
      .reverse()
      .map((e) => `<li><span class="log-round">T${e.round}</span><span>${knowledgeText(e, nameOf)}</span></li>`)
      .join('')}</ol>
  </details>`;
}

function targetList(targets, { act: a = 'pick', dangerous = false } = {}) {
  const nameOf = makeNameOf(state.room);
  return `<div class="targets">${targets
    .map(
      (id) => `<button type="button" class="target ${ui.pick === id ? 'is-selected' : ''} ${dangerous ? 'target-danger' : ''}" data-act="${a}" data-id="${esc(id)}" aria-pressed="${ui.pick === id}">
      ${avatar(state.room, id)}<span>${esc(nameOf(id))}</span>${ui.pick === id ? icon.check(18) : ''}</button>`,
    )
    .join('')}</div>`;
}

function waiting(title, text) {
  return `<div class="card now"><div class="label">Ora</div><h1 class="title">${title}</h1><p class="lead">${text}</p></div>`;
}

function phasePanel() {
  const { game, room, you } = state;
  const n = (id) => esc(makeNameOf(room)(id));
  const has = (type) => game.availableActions.find((a) => a.type === type);
  const pub = publicStatus(game, room);

  switch (game.phase) {
    case 'nomination': {
      const a = has('nominate');
      if (!a) return waiting(pub.title, pub.text);
      return `<div class="card now now-mine">
        <div class="label">Tocca a te · Presidente candidato</div>
        <h1 class="title">Scegli il Cancelliere</h1>
        <p class="small">Chi non compare è escluso dai limiti di mandato o è stato giustiziato.${game.hitlerZone ? ' Attenzione: siamo in zona Hitler.' : ''}</p>
        ${targetList(a.targets)}
        <button type="button" class="btn btn-primary" data-act="nominate" ${ui.pick ? '' : 'disabled'}>${ui.pick ? `Proponi ${n(ui.pick)}` : 'Scegli un giocatore'}</button>
      </div>`;
    }
    case 'election': {
      const a = has('vote');
      const alive = game.players.filter((p) => p.alive);
      const voted = alive.filter((p) => p.hasVoted).length;
      const mine = a?.hasVoted ? myVote() : undefined;
      const dots = alive.map((p) => `<span class="dot ${p.hasVoted ? 'is-on' : ''}"></span>`).join('');
      return `<div class="card now ${a ? 'now-mine' : ''}">
        <div class="label">${a ? 'Tocca a te · Votazione' : 'Votazione'}</div>
        <h1 class="title">Votate il governo</h1>
        <div class="gov">
          <div class="gov-p">${avatar(room, game.presidentId, true)}<b>${n(game.presidentId)}</b><span class="label">Presidente</span></div>
          <span class="gov-plus">+</span>
          <div class="gov-p">${avatar(room, game.nomineeId, true)}<b>${n(game.nomineeId)}</b><span class="label">Candidato Cancelliere</span></div>
        </div>
        ${
          a
            ? `<div class="votes">
          <button type="button" class="ballot ballot-ja ${mine === true ? 'is-selected' : ''}" data-act="vote" data-v="ja" aria-pressed="${mine === true}">${icon.check(28)}<span class="ballot-word">Ja!</span><span class="small">Sì${mine === true ? ' · scelto' : ''}</span></button>
          <button type="button" class="ballot ballot-nein ${mine === false ? 'is-selected' : ''}" data-act="vote" data-v="nein" aria-pressed="${mine === false}">${icon.close(28)}<span class="ballot-word">Nein</span><span class="small">No${mine === false ? ' · scelto' : ''}</span></button>
        </div>`
            : ''
        }
        <div class="card-head"><span class="label">Hanno votato ${voted} su ${alive.length}</span><span class="dots">${dots}</span></div>
        <p class="small">${a ? 'Il voto resta segreto finché non votano tutti, e puoi cambiarlo fino ad allora.' : 'I giustiziati non votano.'}
        ${game.electionTracker === 2 ? ' Se questo governo viene bocciato si va al caos: si promulga la prima legge del mazzo.' : ''}</p>
      </div>`;
    }
    case 'legislative_president': {
      const a = has('presidentDiscard');
      if (!a) return waiting(pub.title, `${pub.text}${electionLine()}`);
      return `<div class="card now now-mine">
        <div class="label">Tocca a te · Presidente</div>
        <h1 class="title">Scarta una legge</h1>
        <p class="small">Hai pescato 3 carte. Tocca quella da scartare: le altre due vanno al Cancelliere. Non puoi mostrarle a nessuno.</p>
        <div class="cards">${game.hand.map((c, i) => policyCard(c, { index: i, selected: ui.card === i, action: 'card' })).join('')}</div>
        <button type="button" class="btn btn-primary" data-act="discard" ${ui.card === null ? 'disabled' : ''}>${ui.card === null ? 'Scegli la carta da scartare' : `Scarta la carta ${game.hand[ui.card] === 'liberal' ? 'liberale' : 'fascista'}`}</button>
      </div>`;
    }
    case 'legislative_chancellor': {
      const a = has('chancellorEnact');
      if (!a) return waiting(pub.title, pub.text);
      const veto = has('proposeVeto');
      return `<div class="card now now-mine">
        <div class="label">Tocca a te · Cancelliere</div>
        <h1 class="title">Promulga una legge</h1>
        <p class="small">Il Presidente ti ha passato 2 carte. Tocca quella da promulgare: l’altra viene scartata.${game.vetoRejected ? ' Il Presidente ha rifiutato il veto: devi promulgare.' : ''}</p>
        <div class="cards">${game.hand.map((c, i) => policyCard(c, { index: i, selected: ui.card === i, action: 'card' })).join('')}</div>
        <button type="button" class="btn btn-primary" data-act="enact" ${ui.card === null ? 'disabled' : ''}>${ui.card === null ? 'Scegli la carta da promulgare' : `Promulga la legge ${game.hand[ui.card] === 'liberal' ? 'liberale' : 'fascista'}`}</button>
        ${veto ? `<button type="button" class="btn-veto" data-act="veto">${icon.veto(26)}Proponi il veto</button><p class="small">Veto: se il Presidente accetta, nessuna legge e un governo fallito in più.</p>` : ''}
      </div>`;
    }
    case 'veto': {
      const a = has('vetoResponse');
      if (!a) return waiting(pub.title, pub.text);
      return `<div class="card now now-mine">
        <div class="label">Tocca a te · Presidente</div>
        <h1 class="title">Il Cancelliere propone il veto</h1>
        <div class="vetobox">${icon.veto(34)}<b>Veto: scartare entrambe le carte?</b></div>
        <p class="small">Queste sono le carte che hai passato. Se accetti vengono scartate entrambe e il tracciato dei governi falliti avanza di 1${game.electionTracker === 2 ? ' (sarà caos)' : ''}. Se rifiuti, il Cancelliere deve promulgarne una.</p>
        <div class="cards cards-static">${(game.hand ?? []).map((c) => policyCard(c, { action: 'none', index: 0 })).join('')}</div>
        <div class="row2">
          <button type="button" class="btn btn-primary" data-act="vetoYes">Accetta il veto</button>
          <button type="button" class="btn btn-ghost" data-act="vetoNo">Rifiuta</button>
        </div>
      </div>`;
    }
    case 'executive_action': {
      const power = game.pendingPower;
      const a = game.availableActions[0];
      if (!a) return waiting(pub.title, pub.text);
      const label = { investigate: 'Indaga su', special_election: 'Nomina Presidente', execution: 'Giustizia' }[power];
      return `<div class="card now now-mine">
        <div class="label">Tocca a te · Potere presidenziale</div>
        <h1 class="title">${icon[power](22)} ${POWER_NAME[power]}</h1>
        <p class="small">${POWER_HELP[power]}</p>
        ${
          power === 'policy_peek'
            ? `<button type="button" class="btn btn-primary" data-act="power" data-type="policyPeek">${icon.eye(16)} Guarda le prime 3 carte</button>`
            : `${targetList(a.targets, { dangerous: power === 'execution' })}
               <button type="button" class="btn ${power === 'execution' ? 'btn-danger' : 'btn-primary'}" data-act="power" data-type="${a.type}" ${ui.pick ? '' : 'disabled'}>${ui.pick ? `${label} ${n(ui.pick)}` : 'Scegli un giocatore'}</button>`
        }
      </div>`;
    }
    case 'game_over':
      return gameOverPanel();
    default:
      return '';
  }
}

function electionLine() {
  const ev = lastVotes(state.game);
  if (!ev) return '';
  const v = Object.values(ev.votes);
  const ja = v.filter(Boolean).length;
  return ` Governo eletto con ${ja} Ja e ${v.length - ja} Nein.`;
}

function statsCard() {
  const st = ui.stats;
  if (!st || !st.total) return `<div class="card"><div class="label">Classifica tra amici</div><p class="small">Nessuna partita finita ancora: la classifica parte dalla prima.</p></div>`;
  const rows = st.leaderboard
    .map(
      (r, i) => `<tr><td>${i + 1}</td><th scope="row">${esc(r.name)}</th><td>${r.wins}/${r.games}</td><td>${Math.round((100 * r.wins) / r.games)}%</td><td>${r.winsLiberal}/${r.asLiberal}</td><td>${r.winsFascist}/${r.asFascist}</td><td>${r.winsHitler}/${r.asHitler}</td></tr>`,
    )
    .join('');
  const last = st.recent[0];
  return `<div class="card stats-card">
    <div class="card-head"><span class="label">Classifica tra amici</span><span class="count">${st.total} ${st.total === 1 ? 'partita' : 'partite'}</span></div>
    <div class="stats-scroll"><table class="stats-table">
      <thead><tr><th></th><th scope="col">Nome</th><th scope="col">Vinte</th><th scope="col">%</th><th scope="col">Lib.</th><th scope="col">Fasc.</th><th scope="col">Hitler</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    <p class="small">Liberali ${st.liberalWins} – Fascisti ${st.fascistWins}. Ultima: vincono i ${last.winner === 'liberal' ? 'Liberali' : 'Fascisti'}, Hitler era ${esc(last.hitler ?? '?')}. Ti riconosco dal nome: usa sempre lo stesso.</p>
  </div>`;
}

function gameOverPanel() {
  const { game, room, you } = state;
  const nameOf = makeNameOf(room);
  const w = game.winner;
  const mine = game.you ? (game.you.party === w.party ? 'Hai vinto!' : 'Hai perso.') : '';
  const rows = game.players
    .map(
      (p) => `<li class="pl ${p.alive ? '' : 'is-dead'} ${p.id === you.id ? 'is-me' : ''}">${avatar(room, p.id)}
      <span class="pl-main"><span class="pl-name">${esc(nameOf(p.id))}${p.id === you.id ? ' <small>(tu)</small>' : ''}</span></span>
      <span class="tag tag-${p.role === 'liberal' ? 'liberal' : 'fascist'}">${roleIcon(p.role, 13)} ${ROLE_NAME[p.role]}</span></li>`,
    )
    .join('');
  return `<div class="card now winner winner-${w.party}">
      <div class="label">Fine partita</div>
      <h1 class="display">${roleIcon(w.party, 34)} Vincono i ${w.party === 'liberal' ? 'Liberali' : 'Fascisti'}</h1>
      <p class="lead">${WIN_REASON[w.reason]} ${mine}</p>
    </div>
    <div class="card"><div class="label">Tutti i ruoli</div><ol class="players">${rows}</ol></div>
    ${statsCard()}
    ${room.hasReplay ? '<button type="button" class="btn btn-ghost" data-act="replayOpen">Rivedi la partita turno per turno</button>' : ''}
    ${
      you.isHost
        ? `<div class="row2"><button type="button" class="btn btn-primary" data-act="start">Nuova partita</button><button type="button" class="btn btn-ghost" data-act="lobby">Torna alla sala</button></div>`
        : '<p class="small center">L’host può avviare una nuova partita.</p>'
    }`;
}

render();
