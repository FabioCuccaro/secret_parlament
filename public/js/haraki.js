// Ingresso di Haraki: entra con un codice oppure scegli un gioco e crea la stanza.
import { savedSession } from '../client.js';
import { setPending } from './pending.js';

const PAGE = { parliament: 'parliament.html', lanterne: 'gioco.html', sincro: 'gioco.html' };
const TITLE = { parliament: 'Secret Parliament', lanterne: 'Lanterne', sincro: 'Sincro' };
const NAME_KEY = 'secretParlament.name';
const $ = (s) => document.querySelector(s);
const join = $('#join');
const create = $('#create');
let chosen = null;

const store = (fn) => {
  try {
    return fn(localStorage);
  } catch {
    return null;
  }
};
for (const f of [join, create]) f.elements.name.value = store((s) => s.getItem(NAME_KEY)) ?? '';

function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (t.hidden = true), 4000);
}

function go(game, msg) {
  store((s) => s.setItem(NAME_KEY, msg.name));
  const target = game === 'parliament' ? 'parliament' : 'cards';
  setPending({ target, msg });
  location.href = PAGE[game];
}

for (const el of document.querySelectorAll('[data-show]')) {
  el.addEventListener('click', () => {
    for (const id of ['entra', 'giochi']) $(`#${id}`).hidden = id !== el.dataset.show;
    window.scrollTo(0, 0);
  });
}

for (const el of document.querySelectorAll('[data-game]')) {
  el.addEventListener('click', () => {
    chosen = el.dataset.game;
    for (const g of document.querySelectorAll('[data-game]')) g.setAttribute('aria-pressed', g === el);
    $('#create-title').textContent = `Nuova stanza: ${TITLE[chosen]}`;
    create.hidden = false;
    create.scrollIntoView({ behavior: 'smooth', block: 'end' });
  });
}

create.addEventListener('submit', (ev) => {
  ev.preventDefault();
  const { name, password, createPassword } = create.elements;
  const msg = { type: 'createRoom', name: name.value, password: password.value, createPassword: createPassword.value };
  if (chosen !== 'parliament') msg.game = chosen;
  go(chosen, msg);
});

join.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const { name, code, password } = join.elements;
  const body = { code: code.value.trim().toUpperCase(), password: password.value };
  try {
    const res = await fetch('entra', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json();
    if (!res.ok) return toast(data.code === 'too_many_attempts' ? 'Troppi tentativi, riprova tra qualche minuto.' : 'Codice stanza o password errati.');
    go(data.game, { type: 'joinRoom', name: name.value, ...body });
  } catch {
    toast('Server non raggiungibile, riprova.');
  }
});

// Posti lasciati in sospeso su questo telefono.
for (const [key, href, label] of [
  ['secretParlament.session', 'parliament.html', 'Secret Parliament'],
  ['haraki.session', 'gioco.html?riprendi', 'Lanterne o Sincro'],
]) {
  const s = savedSession('device', key);
  if (!s?.code) continue;
  const a = document.createElement('a');
  a.className = 'resume';
  a.href = href;
  a.textContent = `Rientra nella stanza ${s.code} (${label})`;
  $('#resume').append(a);
}

fetch('config.json')
  .then((r) => r.json())
  .then((c) => ($('#admin').hidden = !c.createPasswordRequired))
  .catch(() => {});
