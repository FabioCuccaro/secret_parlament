// Icone originali a tratto (SVG in linea, colore = currentColor). Ogni colore di
// partito è sempre accompagnato da una forma e da un'etichetta:
// Liberale = cerchio con croce, Fascista = triangolo, Hitler = corona.

const svg = (body, size = 18, sw = 1.8) =>
  `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

// Simboli dei poteri fascisti (griglia 48, tratto pieno): disegnati per stare grandi sulla plancia.
const svg48 = (body, size = 18) =>
  `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const icon = {
  liberal: (s) => svg('<circle cx="12" cy="12" r="7"/><path d="M12 5v14M5 12h14"/>', s, 1.6),
  fascist: (s) => svg('<path d="M12 4l8 15H4z"/>', s, 1.6),
  hitler: (s) => svg('<path d="M4 18h16M5 16l-1-9 5 4 3-6 3 6 5-4-1 9z"/>', s),
  flag: (s) => svg('<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>', s),
  execution: (s) => svg48('<circle cx="24" cy="24" r="14"/><path d="M24 4v10M24 34v10M4 24h10M34 24h10"/><circle cx="24" cy="24" r="3" fill="currentColor"/>', s),
  investigate: (s) => svg48('<path d="M10 6h18l8 8v10M10 6v36h12"/><path d="M28 6v8h8"/><circle cx="32" cy="32" r="8"/><path d="M38 38l7 7"/><path d="M15 20h10M15 26h6"/>', s),
  special_election: (s) => svg48('<circle cx="14" cy="16" r="4"/><path d="M5 34v-3a9 6 0 0 1 18 0v3z"/><path d="M26 28h14M34 22l6 6-6 6"/><path d="M30 8h12v10"/><circle cx="36" cy="13" r="2.4" fill="currentColor"/>', s),
  policy_peek: (s) => svg48('<rect x="5" y="14" width="12" height="18" rx="2"/><rect x="18" y="10" width="12" height="18" rx="2"/><rect x="31" y="14" width="12" height="18" rx="2"/><path d="M6 40q18-12 36 0q-18 10-36 0z"/><circle cx="24" cy="40" r="2.4" fill="currentColor"/>', s),
  veto: (s) => svg48('<path d="M14 24V12a3 3 0 016 0v10M20 22V8a3 3 0 016 0v14M26 22V10a3 3 0 016 0v14M32 22V14a3 3 0 016 0v18c0 8-6 12-12 12h-4c-6 0-10-4-12-10l-4-8a3 3 0 015-3l5 7"/>', s),
  eye: (s) => svg('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', s),
  check: (s) => svg('<path d="M5 12l5 5 9-10"/>', s),
  star: (s) => svg('<path d="M12 4l2.4 5 5.4.6-4 3.7 1.1 5.3L12 16l-4.9 2.6 1.1-5.3-4-3.7 5.4-.6z"/>', s),
  copy: (s) => svg('<rect x="8" y="8" width="12" height="12" rx="1"/><path d="M4 16V4h12"/>', s),
  screen: (s) => svg('<rect x="3" y="4" width="18" height="12" rx="1"/><path d="M8 20h8M12 16v4"/>', s),
  close: (s) => svg('<path d="M6 6l12 12M18 6L6 18"/>', s),
  menu: (s) => svg('<path d="M4 7h16M4 12h16M4 17h16"/>', s),
  skull: (s) => svg('<path d="M6 17v-3a6 6 0 1 1 12 0v3z"/><path d="M9 21v-4M15 21v-4M12 21v-4"/><circle cx="9.5" cy="12" r="1"/><circle cx="14.5" cy="12" r="1"/>', s),
};

/** Icona per un ruolo o partito. */
export const roleIcon = (role, s) => (icon[role] ?? icon.liberal)(s);
