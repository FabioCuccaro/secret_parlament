// Pagina dei giochi di carte di Haraki (Lanterne e Sincro). Ogni messaggio
// `state` ridisegna la schermata; `ui` tiene solo le scelte non ancora inviate.
import { connect, escapeHtml as esc, savedSession } from '../client.js';
import { buzz, keepAwake } from './device.js';
import { forgetTabSession, takePending } from './pending.js';
import { SUITS, onColor, shape } from './shapes.js';

const KEY = 'haraki.session';
const $app = document.getElementById('app');
const GAME = { lanterne: { name: 'Lanterne', min: 2, max: 5 }, sincro: { name: 'Sincro', min: 2, max: 4 } };

let state = null;
let notice = null;
let wasMyTurn = false;
const ui = { card: null, clue: null, ask: null }; // carta scelta, indizio in preparazione, conferma

let pending = takePending('cards');
if (pending) forgetTabSession(KEY);
let reclaim = !pending && new URLSearchParams(location.search).has('riprendi');

const client = connect({
  mode: 'cards',
  onStatus(s) {
    if (s !== 'open') return;
    setTimeout(() => {
      if (pending) client.send(pending);
      else if (reclaim && savedSession('device', KEY)) client.resume(savedSession('device', KEY));
      else if (!client.session) location.replace('./');
      pending = null;
      reclaim = false;
    });
  },
  onMessage(msg) {
    if (msg.type === 'state') {
      if (state?.game && JSON.stringify(state.game.turn) !== JSON.stringify(msg.game?.turn)) ui.card = ui.clue = null;
      state = msg;
      notice = null;
      keepAwake(msg.room.status === 'playing');
      const mine = msg.game?.turn === msg.you.id && !msg.game.over;
      if (mine && !wasMyTurn) buzz();
      wasMyTurn = mine;
    } else if (msg.type === 'error') {
      toast(msg.message);
      if (!state) notice = msg.message;
      if (msg.code === 'invalid_session') state = null;
    } else if (msg.type === 'left') {
      location.href = './';
      return;
    } else if (msg.type === 'kicked' || msg.type === 'replaced') {
      state = null;
      notice = msg.type === 'kicked' ? "L'host ti ha tolto dalla stanza." : 'Il tuo posto è stato aperto in un’altra scheda o su un altro telefono.';
    } else return;
    render();
  },
});

function toast(text) {
  const t = document.getElementById('toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (t.hidden = true), 4000);
}

const send = (msg) => client.send(msg);
const act = (action) => send({ type: 'action', action });
const nameOf = (id) => esc(state.room.players.find((p) => p.id === id)?.name ?? '?');
const isHost = () => state.room.hostId === state.you.id;
const offline = (id) => !state.room.players.find((p) => p.id === id)?.connected;

function seal(id, size = 40) {
  const i = state.room.players.findIndex((p) => p.id === id);
  const colors = ['#a5391f', '#2b5a86', '#2f6b41', '#5b3a7a', '#8a5a12'];
  return `<span class="seal" style="--s:${size}px;background:${colors[i % colors.length]}" aria-hidden="true">${esc([...(state.room.players[i]?.name ?? '?')][0].toUpperCase())}</span>`;
}

const header = (title, right = '') =>
  `<header class="bar"><span class="brand">${title}</span><span class="code">${esc(state.room.code)}</span>${right}<button type="button" class="menu" data-act="quit" aria-label="Esci o termina">✕</button></header>`;

// ------------------------------------------------------------------ sala

function lobby() {
  const { room } = state;
  const g = GAME[room.game];
  const n = room.players.length;
  const rows = room.players
    .map(
      (p) => `<li>${seal(p.id)}<b>${esc(p.name)}</b><span>${p.id === room.hostId ? 'host' : p.connected ? 'in stanza' : 'offline'}</span>${
        isHost() && p.id !== state.you.id ? `<button type="button" class="menu" data-act="kick" data-v="${p.id}" aria-label="Togli ${esc(p.name)}">✕</button>` : ''
      }</li>`,
    )
    .join('');
  return `${header(g.name)}<main class="screen">
    <div class="row between"><div><div class="label">Codice stanza</div><div class="roomcode">${esc(room.code)}</div></div><button type="button" class="btn ghost small" data-act="invite">Copia<br>invito</button></div>
    <div class="label">Giocatori · ${n} di ${g.max}</div><ul class="players">${rows}</ul>
    ${
      room.game === 'lanterne'
        ? `<label class="check"><input type="checkbox" data-change="sixth" ${room.options.sixth ? 'checked' : ''} ${isHost() ? '' : 'disabled'}> Sesto colore (rosa, con la croce), più difficile</label>
           <p class="small">${n <= 3 ? '5' : '4'} carte a testa, 8 indizi, 3 errori.</p>`
        : '<p class="small">Niente parole né gesti: su Discord mettetevi in muto.</p>'
    }
    ${
      isHost()
        ? `<button type="button" class="btn push" data-act="start" ${n < g.min ? 'disabled' : ''}>${n < g.min ? `Servono almeno ${g.min} giocatori` : 'Inizia la partita'}</button>`
        : '<p class="small push center">Aspetta che l’host inizi la partita.</p>'
    }
  </main>`;
}

// ------------------------------------------------------------------ Lanterne

/** Carta scoperta: forma grande su fondo colorato, numero in inchiostro. */
function face(c, { mark = false, known = false } = {}) {
  return `<span class="card${mark ? ' mark' : ''}" style="--c:${SUITS[c.color].color}"><span class="card-top">${shape(c.color, 32, onColor(c.color))}</span><span class="card-n">${c.rank}</span>${
    known && (c.knownColor || c.knownRank) ? `<span class="knows">sa ${c.knownColor ? shape(c.color, 12) : ''}${c.knownRank ? c.rank : ''}</span>` : ''
  }</span>`;
}

/** La mia carta: coperta, con ciò che mi hanno detto. */
function back(c, i) {
  const on = ui.card === c.id;
  const what = [c.color ? SUITS[c.color].name : '', c.rank ?? ''].filter((x) => x !== '').join(' ');
  return `<button type="button" class="card back${on ? ' on' : ''}" data-act="pick" data-v="${c.id}" aria-pressed="${on}" aria-label="Carta ${i + 1}${what ? `: ${what}` : ', sconosciuta'}">
    ${c.color ? shape(c.color, 30, SUITS[c.color].color, '#efe8d8') : ''}
    ${c.rank ? `<span class="card-n">${c.rank}</span>` : ''}
    ${c.color ? `<small>${SUITS[c.color].name}</small>` : ''}
    ${!c.color && !c.rank ? '<span class="card-n dim">?</span>' : ''}
  </button>`;
}

function logLine(e) {
  const who = nameOf(e.by);
  if (e.type === 'clue') return `${who} dice a ${nameOf(e.targetId)}: ${e.color ? SUITS[e.color].name : `numero ${e.rank}`} (${e.cards.length} ${e.cards.length === 1 ? 'carta' : 'carte'})`;
  const card = `${SUITS[e.color].name} ${e.rank}`;
  if (e.type === 'discard') return `${who} scarta ${card}`;
  return e.ok ? `${who} accende ${card}` : `${who} sbaglia con ${card}`;
}

const dots = (n, tot, cls, glyph) => Array.from({ length: tot }, (_, i) => `<span class="tok ${cls}${i < n ? ' full' : ''}">${i < n ? glyph : ''}</span>`).join('');

function lanterne() {
  const g = state.game;
  const me = state.you.id;
  const myTurn = g.turn === me && !g.over;
  if (g.over) return lanterneOver();
  if (ui.clue) return clueScreen();
  const lit = Object.values(g.stacks).reduce((a, b) => a + b, 0);
  const stacks = g.colors
    .map((c) => (g.stacks[c] ? face({ color: c, rank: g.stacks[c] }) : `<span class="card empty" aria-label="${SUITS[c].name}: vuota">${shape(c, 28, 'none', '#1b1a17')}</span>`))
    .join('');
  // Parte da chi gioca dopo di me.
  const start = g.order.indexOf(me);
  const others = g.order.slice(start + 1).concat(g.order.slice(0, start));
  const hands = others
    .map(
      (id) => `<div class="hand${g.turn === id ? ' turn' : ''}">${seal(id, 30)}<div><b>${nameOf(id)}${g.turn === id ? ' · sta giocando' : ''}${offline(id) ? ' · offline' : ''}</b><div class="cards">${g.hands[id].map((c) => face(c, { known: true })).join('')}</div></div></div>`,
    )
    .join('');
  const picked = ui.card != null;
  return `${header('Lanterne', `<span class="chip${myTurn ? ' hot' : ''}">${myTurn ? 'TOCCA A TE' : `Turno di ${nameOf(g.turn)}`}</span>`)}
  <main class="table">
    <div class="row between">
      <div><div class="label">Indizi ${g.clues}/8</div><div class="toks">${dots(g.clues, 8, 'clue', '')}</div></div>
      <div><div class="label">Errori ${g.errors}/3</div><div class="toks">${dots(g.errors, 3, 'err', '✕')}</div></div>
      <div class="deck"><div class="label">Mazzo</div><span class="num">${g.deckCount}</span></div>
    </div>
    <div class="label">Lanterne accese · ${lit} su ${g.colors.length * 5}${g.finalTurns !== null ? ` · ultimo giro: ${g.finalTurns} turni` : ''}</div>
    <div class="cards stacks">${stacks}</div>
    ${g.log.length ? `<ul class="log">${g.log.slice(-2).reverse().map((e) => `<li>${logLine(e)}</li>`).join('')}</ul>` : ''}
    ${g.discard.length ? `<details class="discard" data-keep><summary>Scarti (${g.discard.length})</summary><div class="cards wrap">${[...g.discard].sort((a, b) => g.colors.indexOf(a.color) - g.colors.indexOf(b.color) || a.rank - b.rank).map((c) => face(c)).join('')}</div></details>` : ''}
    ${hands}
  </main>
  <footer class="mine">
    <div class="label">La tua mano (non la vedi)${myTurn ? ' · scegline una' : ''}</div>
    <div class="cards">${g.hands[me].map(back).join('')}</div>
    <div class="row">
      <button type="button" class="btn grow" data-act="clue" ${myTurn && g.clues ? '' : 'disabled'}>Dai indizio</button>
      <button type="button" class="btn ghost" data-act="play" ${myTurn && picked ? '' : 'disabled'}>Gioca</button>
      <button type="button" class="btn ghost" data-act="discard" ${myTurn && picked && g.clues < 8 ? '' : 'disabled'}>Scarta</button>
    </div>
  </footer>`;
}

function clueScreen() {
  const g = state.game;
  const { target, color, rank } = ui.clue;
  const hand = g.hands[target];
  const touched = (c) => (color ? c.color === color : c.rank === rank);
  const count = color || rank ? hand.filter(touched).length : 0;
  const people = g.order
    .filter((id) => id !== state.you.id)
    .map((id) => `<button type="button" class="pill${id === target ? ' on' : ''}" data-act="target" data-v="${id}">${seal(id, 26)}${nameOf(id)}</button>`)
    .join('');
  const colors = g.colors
    .map((c) => `<button type="button" class="pill${c === color ? ' on' : ''}" data-act="color" data-v="${c}">${shape(c, 22, SUITS[c].color, '#1b1a17')}${SUITS[c].name}</button>`)
    .join('');
  const ranks = [1, 2, 3, 4, 5].map((n) => `<button type="button" class="pill num${n === rank ? ' on' : ''}" data-act="rank" data-v="${n}">${n}</button>`).join('');
  return `<header class="bar"><button type="button" class="link" data-act="clueBack">← Tavolo</button><span class="brand end">Dai un indizio</span></header>
  <main class="screen">
    <div class="label">1 · A chi?</div><div class="row wrap">${people}</div>
    <div class="label">2 · Che cosa dici?</div><div class="row wrap">${colors}</div><div class="row">${ranks}</div>
    <div class="panel"><div class="label">Anteprima: le carte di ${nameOf(target)}</div>
      <div class="cards">${hand.map((c) => face(c, { mark: (color || rank) && touched(c) })).join('')}</div>
      <p>${color || rank ? (count ? `Tocca ${count} ${count === 1 ? 'carta' : 'carte'}.` : 'Non tocca nessuna carta: scegli altro.') : 'Scegli un colore o un numero.'}</p></div>
    <p class="small">L’indizio lo vedono tutti. Costa 1: ne restano ${g.clues - 1}.</p>
    <button type="button" class="btn push" data-act="clueSend" ${count ? '' : 'disabled'}>Conferma indizio</button>
  </main>`;
}

const again = () =>
  isHost() ? '<button type="button" class="btn push" data-act="toLobby">Torna in sala per un’altra partita</button>' : '<p class="small push center">L’host può avviare un’altra partita.</p>';

function lanterneOver() {
  const g = state.game;
  const why = { errors: 'Tre errori: le lanterne si spengono.', complete: 'Tutte le lanterne accese!', deck: 'Carte finite.' }[g.over.reason];
  return `${header('Lanterne')}<main class="screen">
    <h1 class="title">${why}</h1>
    <div class="roomcode">${g.over.score}<small> / ${g.over.max}</small></div>
    <div class="cards stacks">${g.colors.map((c) => (g.stacks[c] ? face({ color: c, rank: g.stacks[c] }) : `<span class="card empty">${shape(c, 28, 'none', '#1b1a17')}</span>`)).join('')}</div>
    <div class="label">Le mani</div>
    ${g.order.map((id) => `<div class="hand">${seal(id, 30)}<div><b>${nameOf(id)}</b><div class="cards">${g.hands[id].map((c) => face(c)).join('')}</div></div></div>`).join('')}
    ${again()}
  </main>`;
}

// ------------------------------------------------------------------ Sincro

const numCard = (n, cls = '') => `<span class="ncard ${cls}"><b>${n}</b></span>`;

function sincroNews(g) {
  const l = g.last;
  if (!l) return '';
  const list = (items) => items.map((x) => `${nameOf(x.by)} aveva ${x.card}`).join(', ');
  const out = [];
  if (l.type === 'play' && l.burned.length) out.push(`✕ Persa una vita: ${nameOf(l.by)} ha giocato ${l.card}, ma ${list(l.burned)}.`);
  if (l.type === 'sigh') out.push(`Sospiro: scartate ${list(l.dropped)}.`);
  if (l.levelDone) out.push(`Livello ${l.levelDone} superato!${l.reward === 'life' ? ' +1 vita.' : l.reward === 'sigh' ? ' +1 sospiro.' : ''}`);
  return out.length ? `<p class="news" role="status">${out.join('<br>')}</p>` : '';
}

function sincro() {
  const g = state.game;
  const me = state.you.id;
  if (g.over)
    return `${header('Sincro')}<main class="screen"><h1 class="title">${g.over.won ? 'Ce l’avete fatta!' : 'Vite finite.'}</h1>
      <p class="lead">${g.over.won ? `Superati tutti i ${g.levels} livelli.` : `Vi siete fermati al livello ${g.over.level} di ${g.levels}.`}</p>${sincroNews(g)}${again()}</main>`;
  const others = g.order
    .filter((id) => id !== me)
    .map(
      (id) =>
        `<div class="opp">${seal(id, 36)}<b>${nameOf(id)}</b><span class="backs">${'<i></i>'.repeat(Math.min(g.counts[id], 12))}</span><small>${g.counts[id]} ${g.counts[id] === 1 ? 'carta' : 'carte'}${offline(id) ? ' · offline' : !g.playing ? (g.ready.includes(id) ? ' · ✓ pronto' : ' · aspetta') : g.sigh.includes(id) ? ' · vuole sospirare' : ''}</small></div>`,
    )
    .join('');
  const low = g.hand[0];
  const asked = g.sigh.length > 0;
  const agreed = g.sigh.includes(me);
  return `${header('Sincro', `<span class="chip">LIVELLO ${g.level} / ${g.levels}</span>`)}
  <main class="table">
    <div class="row between">
      <div><div class="label">Vite ${g.lives}</div><div class="toks">${dots(g.lives, Math.max(g.lives, state.room.players.length), 'life', '♥')}</div></div>
      <div><div class="label">Sospiri ${g.sighs}</div><div class="toks">${dots(g.sighs, Math.max(g.sighs, 1), 'clue', '')}</div></div>
    </div>
    <div class="row opps">${others}</div>
    ${sincroNews(g)}
    <div class="pile"><div class="label">${g.playing ? 'Ultima carta giocata' : 'Concentratevi'}</div>
      ${g.playing ? numCard(g.top ?? '–', 'big') : ''}
      <p class="small center">${g.playing ? 'Silenzio. Giocate quando sentite che è il momento.' : 'Si parte quando tutti toccano “Pronto”.'}</p>
    </div>
    ${g.lost.length ? `<p class="small">Scartate in questo livello: ${[...g.lost].sort((a, b) => a - b).join(', ')}</p>` : ''}
  </main>
  <footer class="mine">
    <div class="label">Le tue carte</div>
    <div class="cards center wrap">${g.hand.map((n, i) => numCard(n, i ? '' : 'low')).join('') || '<p class="small">Hai finito le carte.</p>'}</div>
    ${
      !g.playing
        ? `<button type="button" class="btn" data-act="ready" ${g.ready.includes(me) ? 'disabled' : ''}>${g.ready.includes(me) ? 'Aspetto gli altri…' : 'Pronto'}</button>`
        : `<button type="button" class="btn big" data-act="playLow" data-v="${low ?? ''}" ${low === undefined ? 'disabled' : ''}>${low === undefined ? 'Aspetta gli altri' : `Gioca il ${low}`}</button>
           <div class="row">${
             asked
               ? `<button type="button" class="btn ghost grow" data-act="sigh" ${agreed || low === undefined ? 'disabled' : ''}>${agreed ? 'Aspetto gli altri…' : 'Sì al sospiro'}</button><button type="button" class="btn ghost grow" data-act="sighCancel">No</button>`
               : `<button type="button" class="btn ghost grow" data-act="sigh" ${g.sighs && low !== undefined ? '' : 'disabled'}>Proponi sospiro</button>`
           }</div>`
    }
  </footer>`;
}

// ------------------------------------------------------------------ azioni

function confirmBox() {
  if (!ui.ask) return '';
  return `<div class="overlay" role="dialog" aria-modal="true"><div class="sheet"><p>${esc(ui.ask.text)}</p><div class="row"><button type="button" class="btn ghost grow" data-act="askNo">Annulla</button><button type="button" class="btn grow" data-act="askOk">${esc(ui.ask.ok)}</button></div></div></div>`;
}
const ask = (text, ok, fn) => (ui.ask = { text, ok, fn });

const handlers = {
  invite: () => {
    const text = `Haraki, ${GAME[state.room.game].name}: stanza ${state.room.code} – ${location.origin}${location.pathname.replace(/gioco\.html$/, '')} (la password ve la dico io)`;
    navigator.clipboard?.writeText(text).then(() => toast('Invito copiato'), () => toast(text));
    if (!navigator.clipboard) toast(text);
  },
  start: () => send({ type: 'start' }),
  toLobby: () => send({ type: 'toLobby' }),
  kick: (v) => send({ type: 'kick', playerId: v }),
  quit: () => {
    const playing = state.room.status === 'playing';
    if (playing && isHost()) return ask('Terminare la partita per tutti e tornare in sala?', 'Termina', () => send({ type: 'toLobby' }));
    ask(playing ? 'Uscire? Il tuo posto resta: puoi rientrare.' : 'Uscire dalla stanza?', 'Esci', () => {
      if (playing) location.href = './';
      else send({ type: 'leave' });
    });
  },
  askNo: () => (ui.ask = null),
  askOk: () => {
    const { fn } = ui.ask;
    ui.ask = null;
    fn();
  },
  pick: (v) => (ui.card = ui.card === Number(v) ? null : Number(v)),
  play: () => {
    act({ type: 'play', cardId: ui.card });
    ui.card = null;
  },
  discard: () => {
    act({ type: 'discard', cardId: ui.card });
    ui.card = null;
  },
  clue: () => (ui.clue = { target: state.game.order[(state.game.order.indexOf(state.you.id) + 1) % state.game.order.length] }),
  clueBack: () => (ui.clue = null),
  target: (v) => (ui.clue = { ...ui.clue, target: v }),
  color: (v) => (ui.clue = { target: ui.clue.target, color: v }),
  rank: (v) => (ui.clue = { target: ui.clue.target, rank: Number(v) }),
  clueSend: () => {
    const { target, color, rank } = ui.clue;
    act({ type: 'clue', targetId: target, ...(color ? { color } : { rank }) });
    ui.clue = null;
  },
  ready: () => act({ type: 'ready' }),
  playLow: (v) => act({ type: 'play', card: Number(v) }),
  sigh: () => act({ type: 'sigh' }),
  sighCancel: () => act({ type: 'sighCancel' }),
};

$app.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]');
  if (!el || el.disabled) return;
  handlers[el.dataset.act]?.(el.dataset.v);
  if (state) render();
});
$app.addEventListener('change', (ev) => {
  if (ev.target.dataset.change === 'sixth') send({ type: 'settings', sixth: ev.target.checked });
});

function render() {
  if (!state) {
    $app.innerHTML = `<main class="screen"><p class="lead">${esc(notice ?? 'Caricamento…')}</p><a class="btn" href="./">Torna a Haraki</a></main>`;
    return;
  }
  const { room } = state;
  document.title = `${GAME[room.game].name} · Haraki`;
  const open = $app.querySelector('details[data-keep]')?.open;
  const body = room.status === 'lobby' ? lobby() : room.game === 'lanterne' ? lanterne() : sincro();
  $app.innerHTML = body + confirmBox();
  if (open) $app.querySelector('details[data-keep]')?.setAttribute('open', '');
}
