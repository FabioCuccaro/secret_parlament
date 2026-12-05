// Icone originali a tratto (SVG in linea, colore = currentColor). Ogni colore di
// partito è sempre accompagnato da una forma e da un'etichetta:
// Liberale = cerchio con croce, Fascista = triangolo, Hitler = corona.

const svg = (body, size = 18, sw = 1.8) =>
  `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const icon = {
  liberal: (s) => svg('<circle cx="12" cy="12" r="7"/><path d="M12 5v14M5 12h14"/>', s, 1.6),
  fascist: (s) => svg('<path d="M12 4l8 15H4z"/>', s, 1.6),
  hitler: (s) => svg('<path d="M4 18h16M5 16l-1-9 5 4 3-6 3 6 5-4-1 9z"/>', s),
  flag: (s) => svg('<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>', s),
  execution: (s) => svg('<path d="M6 18L18 6M6 6l12 12"/>', s),
  investigate: (s) => svg('<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>', s),
  special_election: (s) => svg('<path d="M4 12h12M12 6l6 6-6 6"/><path d="M20 5v14"/>', s),
  policy_peek: (s) => svg('<rect x="3" y="6" width="8" height="12" rx="1"/><rect x="13" y="6" width="8" height="12" rx="1"/><path d="M7 3h10"/>', s),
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
