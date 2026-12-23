// Extra del telefono: schermo sempre acceso (Wake Lock) e vibrazione quando
// tocca al giocatore. Tutto opzionale: se il browser non li supporta, non succede nulla.
import { whoActs } from './turn.js';

/** Vero se, nello stato di gioco, ora si aspetta una mossa da questo giocatore. */
export function isMyTurn(game, myId) {
  if (!game || !myId || game.phase === 'game_over') return false;
  return whoActs(game).ids.includes(myId);
}

/** Chiave che cambia ogni volta che comincia un "tocca a te" nuovo (per vibrare una sola volta). */
export function turnKey(game, myId) {
  return isMyTurn(game, myId) ? `${game.round}:${game.phase}` : null;
}

let lock = null;
let wanted = false;

async function acquire() {
  if (!wanted || lock || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
  try {
    lock = await navigator.wakeLock.request('screen');
    lock.addEventListener('release', () => {
      lock = null;
    });
  } catch {
    lock = null; // negato (es. risparmio energetico): pazienza
  }
}

/** Tiene lo schermo acceso finché `on` è vero (il blocco va richiesto di nuovo quando si torna alla scheda). */
export function keepAwake(on) {
  wanted = on;
  if (on) acquire();
  else if (lock) {
    lock.release().catch(() => {});
    lock = null;
  }
}

if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => acquire());

/** Due vibrazioni brevi. */
export function buzz() {
  try {
    navigator.vibrate?.([120, 80, 120]);
  } catch {
    /* niente */
  }
}
