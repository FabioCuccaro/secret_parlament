// Ogni colore di Lanterne ha anche una forma sua, grande e ben distinta: il
// gioco deve restare leggibile senza vedere i colori (daltonismo). I colori
// sono scelti per differire anche in chiaro/scuro.
export const SUITS = Object.freeze({
  rosso: { name: 'Rosso', color: '#a63a2b', shape: 'cerchio', path: '<circle cx="12" cy="12" r="9.5"/>' },
  giallo: { name: 'Giallo', color: '#f2c53d', shape: 'triangolo', path: '<path d="M12 2.5 22.5 21h-21z"/>', dark: true },
  verde: { name: 'Verde', color: '#2e8565', shape: 'quadrato', path: '<path d="M3.5 3.5h17v17h-17z"/>' },
  blu: { name: 'Blu', color: '#1d4680', shape: 'rombo', path: '<path d="M12 1 20 12 12 23 4 12z"/>' },
  viola: { name: 'Viola', color: '#5b3a7a', shape: 'stella', path: '<path d="M12 1.5l3 7.2 7.8.6-6 5 1.9 7.6L12 17.8l-6.7 4.1 1.9-7.6-6-5 7.8-.6z"/>' },
  rosa: { name: 'Rosa', color: '#e79ac0', shape: 'croce', path: '<path d="M8.5 2.5h7v6h6v7h-6v6h-7v-6h-6v-7h6z"/>', dark: true },
});

export const onColor = (id) => (SUITS[id].dark ? '#1b1a17' : '#ffffff');

export function shape(id, size, fill = SUITS[id].color, stroke = 'none') {
  const s = SUITS[id];
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" role="img" aria-label="${s.name}, ${s.shape}" fill="${fill}" stroke="${stroke}" stroke-width="1.5" stroke-linejoin="round">${s.path}</svg>`;
}
