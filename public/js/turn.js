// Spiegazione del turno ("giro"): a che passo siamo e chi deve agire.
// Funzioni pure sulla vista di gioco, così si possono provare con i test.

export const STEPS = [
  { id: 'nomination', label: 'Nomina', who: 'Presidente', text: 'Il Presidente sceglie chi vuole come Cancelliere.' },
  { id: 'election', label: 'Voto', who: 'Tutti', text: 'Tutti i giocatori vivi votano Ja! o Nein. Se vincono i Ja! il governo passa; altrimenti sale di 1 il tracciato dei governi falliti.' },
  { id: 'legislative', label: 'Leggi', who: 'Presidente e Cancelliere', text: 'Il Presidente pesca 3 carte, ne scarta 1 e passa le altre 2. Il Cancelliere ne promulga 1 (dopo 5 leggi fasciste può proporre il veto).' },
  { id: 'power', label: 'Potere', who: 'Presidente', text: 'Se la legge fascista promulgata dà un potere (indagine, elezione speciale, anteprima, esecuzione), il Presidente lo usa.' },
];

export const ROUND_END = 'Finito il turno, la presidenza passa al giocatore successivo in senso orario (saltando i giustiziati) e si ricomincia dalla nomina.';

/** Indice del passo corrente (0–3), oppure -1 a partita finita. */
export function stepIndex(phase) {
  switch (phase) {
    case 'nomination':
      return 0;
    case 'election':
      return 1;
    case 'legislative_president':
    case 'legislative_chancellor':
    case 'veto':
      return 2;
    case 'executive_action':
      return 3;
    default:
      return -1;
  }
}

/**
 * Chi deve agire ora: { ids, role, text }. `ids` sono i giocatori da cui si
 * aspetta una mossa; `text` è una frase senza nomi (il nome lo mette la UI).
 */
export function whoActs(game) {
  switch (game.phase) {
    case 'nomination':
      return { ids: [game.presidentId], role: 'Presidente', text: 'sceglie il Cancelliere' };
    case 'election': {
      const missing = game.players.filter((p) => p.alive && !p.hasVoted).map((p) => p.id);
      return { ids: missing, role: null, text: missing.length ? `devono ancora votare (${missing.length})` : 'hanno votato tutti' };
    }
    case 'legislative_president':
      return { ids: [game.presidentId], role: 'Presidente', text: 'scarta una carta su 3' };
    case 'legislative_chancellor':
      return { ids: [game.chancellorId], role: 'Cancelliere', text: 'promulga una carta su 2 (o propone il veto)' };
    case 'veto':
      return { ids: [game.presidentId], role: 'Presidente', text: 'accetta o rifiuta il veto' };
    case 'executive_action':
      return { ids: [game.presidentId], role: 'Presidente', text: 'usa il potere presidenziale' };
    default:
      return { ids: [], role: null, text: '' };
  }
}
