// Generatore pseudo-casuale con seme (mulberry32). Lo stato del generatore vive
// nello stato di gioco, così il motore resta puro e le partite sono riproducibili.

export function normalizeSeed(seed) {
  if (typeof seed === 'number' && Number.isFinite(seed)) return seed >>> 0;
  if (typeof seed === 'string') {
    let h = 2166136261;
    for (let i = 0; i < seed.length; i++) {
      h ^= seed.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  throw new TypeError('seed deve essere un numero o una stringa');
}

/** Restituisce un numero in [0, 1) e avanza state.rng. */
export function random(state) {
  state.rng = (state.rng + 0x6d2b79f5) >>> 0;
  let t = state.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function randomInt(state, n) {
  return Math.floor(random(state) * n);
}

/** Mescola l'array sul posto (Fisher–Yates) e lo restituisce. */
export function shuffle(state, arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randomInt(state, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
