// Simboli dei giocatori ("sigilli"). Disegni originali a tratto; il colore sta in
// themes.css (--seal-<nome>), tinte neutre diverse dal blu/rosso dei partiti.
// L'elenco deve coincidere con EMBLEMS in src/server/protocol.js.

const BODY = {
  gufo: '<path d="M7 20V9a5 5 0 0110 0v11z"/><circle cx="10" cy="10" r="1.6"/><circle cx="14" cy="10" r="1.6"/><path d="M12 12l-.8 1.6h1.6zM7 6l2 1.2M17 6l-2 1.2"/>',
  volpe: '<path d="M4 5l5 3h6l5-3-1 8-7 7-7-7z"/><path d="M12 16.5v1M9 12h.01M15 12h.01"/>',
  torre: '<path d="M6 20V9h12v11M5 9V5h2v2h3V5h4v2h3V5h2v4M10 20v-5h4v5"/>',
  stella: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
  chiave: '<circle cx="8" cy="8" r="4"/><path d="M11 11l9 9M16 16l2-2M18 18l2-2"/>',
  bilancia: '<path d="M12 4v16M6 20h12M5 8h14M5 8l-3 7a3 3 0 006 0zM19 8l-3 7a3 3 0 006 0z"/>',
  luna: '<path d="M20 14A8 8 0 1110 4a6.5 6.5 0 0010 10z"/>',
  fiamma: '<path d="M12 3c1 4 5 6 5 11a5 5 0 01-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-4-1-6 1-10z"/>',
  ancora: '<circle cx="12" cy="6" r="2"/><path d="M12 8v13M7 12h10M5 15c0 4 3 6 7 6s7-2 7-6"/>',
  cilindro: '<path d="M7 15V6h10v9M4 17c0-1.5 3-2 8-2s8 .5 8 2-3 2-8 2-8-.5-8-2zM7 12h10"/>',
  occhio: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="2.5"/>',
  penna: '<path d="M20 4C10 4 6 9 6 15l-2 5 5-2c6 0 11-4 11-14zM9 15l6-6"/>',
};

export const EMBLEMS = Object.keys(BODY);

const LABEL = { gufo: 'Gufo', volpe: 'Volpe', torre: 'Torre', stella: 'Stella', chiave: 'Chiave', bilancia: 'Bilancia', luna: 'Luna', fiamma: 'Fiamma', ancora: 'Ancora', cilindro: 'Cilindro', occhio: 'Occhio', penna: 'Penna' };
export const emblemLabel = (key) => LABEL[key] ?? key;

/** Il sigillo: cerchio con anello e simbolo. `size` in px (il resto lo decide il CSS). */
export function sealSvg(key, size = 22) {
  const body = BODY[key] ?? BODY.stella;
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

/** Sigillo completo (anello + simbolo), pronto da mettere in pagina. */
export function seal(key, { large = false } = {}) {
  const k = BODY[key] ? key : 'stella';
  return `<span class="seal seal-${k} ${large ? 'seal-lg' : ''}" title="${emblemLabel(k)}">${sealSvg(k, large ? 30 : 20)}</span>`;
}
