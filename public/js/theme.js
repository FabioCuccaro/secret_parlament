// Temi grafici. Tutto l'aspetto (colori, font, angoli, carte) sta in
// css/themes.css come variabili: qui si sceglie solo quale tema attivare.
// Si può forzare con ?tema=notte nell'indirizzo (comodo per il tavolo su TV).

export const THEMES = [
  { id: 'manifesto', name: 'Manifesto' },
  { id: 'dossier', name: 'Dossier' },
  { id: 'notte', name: 'Notte' },
];
const KEY = 'secretParlament.theme';

export function currentTheme() {
  const fromUrl = new URLSearchParams(location.search).get('tema');
  if (THEMES.some((t) => t.id === fromUrl)) return fromUrl;
  try {
    const saved = localStorage.getItem(KEY);
    if (THEMES.some((t) => t.id === saved)) return saved;
  } catch {
    /* niente */
  }
  return THEMES[0].id;
}

export function applyTheme(id) {
  if (id) {
    try {
      localStorage.setItem(KEY, id);
    } catch {
      /* niente */
    }
    const url = new URL(location.href);
    if (url.searchParams.has('tema')) {
      url.searchParams.set('tema', id);
      history.replaceState(null, '', url);
    }
  }
  const theme = id ?? currentTheme();
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#F2EDE2';
}

export function themeSwitcher() {
  const cur = currentTheme();
  return `<div class="theme-switch"><span class="label">Stile</span>${THEMES.map(
    (t) => `<button type="button" class="chip ${t.id === cur ? 'is-on' : ''}" data-act="theme" data-v="${t.id}" aria-pressed="${t.id === cur}">${t.name}</button>`,
  ).join('')}</div>`;
}
