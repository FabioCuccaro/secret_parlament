// Illustrazioni originali (SVG in linea): ritratti dei ruoli, colomba e teschio
// dei partiti, medaglione di appartenenza. Colori fissi per ruolo/partito, scelti
// per stare bene su tutti i temi; la forma e la scritta restano sempre presenti.

const PAPER = '#f1e6cc';
const INK = '#1e1b16';
const GOLD = '#c8962e';

export const dove = (c = '#2b5a86') =>
  `<svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true"><path d="M10 40c10 2 14-4 18-10 3 5 9 8 16 6-4-3-6-6-6-10 8 2 14-4 14-12-8 4-14 2-20 2-8 0-14 6-16 14-2 6-4 8-6 10z" fill="${c}"/><circle cx="46" cy="16" r="1.6" fill="${PAPER}"/><path d="M14 52q16 6 36-4M20 54l-3-6M30 56l-1-7M40 53l1-6" stroke="${c}" stroke-width="2.2" fill="none" stroke-linecap="round"/></svg>`;

export const skull = (c = '#a5391f', e = PAPER) =>
  `<svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true"><path d="M32 8c-12 0-20 8-20 19 0 7 3 11 8 14v8h24v-8c5-3 8-7 8-14C52 16 44 8 32 8z" fill="${c}"/><circle cx="24" cy="29" r="6" fill="${e}"/><circle cx="40" cy="29" r="6" fill="${e}"/><path d="M32 36l-3 7h6z" fill="${e}"/><path d="M26 49v-5M32 49v-5M38 49v-5" stroke="${e}" stroke-width="2.4"/><path d="M10 52c8 6 36 6 44 0" stroke="${c}" stroke-width="3" fill="none" stroke-linecap="round"/></svg>`;

const bustLib = `<svg viewBox="0 0 100 120" width="100%" height="100%" aria-hidden="true"><path d="M8 120C8 92 28 84 50 84S92 92 92 120z" fill="#5b86b0"/><path d="M42 84h16l-8 16z" fill="${PAPER}"/><path d="M47 90h6l2 22-5 4-5-4z" fill="#a5391f"/><rect x="43" y="68" width="14" height="18" fill="#e2b98f"/><ellipse cx="50" cy="52" rx="20" ry="24" fill="#efc9a0"/><path d="M29 48c-2-18 10-26 21-26s24 8 21 26c-3-8-8-12-21-12s-18 4-21 12z" fill="${INK}"/><circle cx="41" cy="52" r="7" fill="none" stroke="${INK}" stroke-width="2.4"/><circle cx="59" cy="52" r="7" fill="none" stroke="${INK}" stroke-width="2.4"/><path d="M48 52h4" stroke="${INK}" stroke-width="2.4"/><path d="M40 66q10 6 20 0" stroke="${INK}" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M62 68l16 6" stroke="#6b4a2a" stroke-width="3.5" stroke-linecap="round"/><circle cx="80" cy="75" r="4" fill="#6b4a2a"/></svg>`;

const bustFas = `<svg viewBox="0 0 100 120" width="100%" height="100%" aria-hidden="true"><path d="M6 120C6 92 26 84 50 84S94 92 94 120z" fill="#b8452a"/><path d="M38 84l12 14 12-14z" fill="${PAPER}"/><path d="M20 96l12 4M80 96l-12 4" stroke="#7c2a16" stroke-width="3"/><rect x="43" y="68" width="14" height="18" fill="#d9a77c"/><path d="M30 44h40v22q-4 12-20 12T30 66z" fill="#e6b88c"/><path d="M26 40q24-26 48 0v6H26z" fill="#7c2a16"/><path d="M22 44h56l-4 6H26z" fill="${INK}"/><path d="M44 30h12l-6 8z" fill="${GOLD}"/><rect x="33" y="52" width="34" height="8" rx="2" fill="${INK}"/><path d="M42 70h16" stroke="${INK}" stroke-width="3" stroke-linecap="round"/></svg>`;

const bustHit = `<svg viewBox="0 0 100 120" width="100%" height="100%" aria-hidden="true"><path d="M4 120C4 90 24 80 50 80S96 90 96 120z" fill="#5a2a22"/><path d="M30 80l20 22 20-22v-8H30z" fill="#2a1311"/><path d="M50 102v18" stroke="${GOLD}" stroke-width="3"/><rect x="42" y="64" width="16" height="16" fill="#d9a77c"/><path d="M32 42h36v24q-3 12-18 12T32 66z" fill="#e6b88c"/><path d="M24 40l6-22h40l6 22z" fill="#2a1311"/><path d="M22 42h56l-3 7H25z" fill="${INK}"/><path d="M36 26l7-5 7 6 7-6 7 5-3 9H39z" fill="${GOLD}"/><path d="M38 54l10 3M62 54l-10 3" stroke="${INK}" stroke-width="3" stroke-linecap="round"/><path d="M42 69h16" stroke="${INK}" stroke-width="3" stroke-linecap="round"/></svg>`;

/** Ritratto per ruolo: liberal | fascist | hitler. */
export const bust = (role) => (role === 'liberal' ? bustLib : role === 'hitler' ? bustHit : bustFas);

/** Medaglione di appartenenza: colomba (liberale) o teschio (fascista). */
export function partySeal(party) {
  const lib = party === 'liberal';
  const c = lib ? '#2b5a86' : '#a5391f';
  return `<span class="party-seal party-seal-${lib ? 'liberal' : 'fascist'}">${lib ? dove(c) : skull(c)}</span>`;
}

/** Emblema del partito, per le leggi. */
export const partyEmblem = (party) => (party === 'liberal' ? dove(PAPER) : skull(PAPER, '#a5391f'));
