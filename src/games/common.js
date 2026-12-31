// Utilità condivise dai giochi di carte di Haraki. I motori sono funzioni pure
// (salvo il generatore casuale passato da fuori) su uno stato solo-JSON, così le
// stanze si possono salvare su file.

export class GameError extends Error {
  constructor(code, message) {
    super(message ?? code);
    this.code = code;
  }
}
export const fail = (code, message) => {
  throw new GameError(code, message);
};

/** Fisher-Yates. `rand(n)` restituisce un intero in [0, n). */
export function shuffle(list, rand) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
