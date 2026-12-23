// Storico delle partite finite e classifica tra amici.
// Niente account: chi gioca è identificato dal NOME scelto in stanza (senza distinguere
// maiuscole, accenti e spazi doppi). Chi usa un nome diverso conta come un'altra persona.
// Le partite stanno in DATA_DIR/stats.json (scrittura atomica); senza DATA_DIR restano in memoria.

import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const STATS_FILE = 'stats.json';
export const STATS_VERSION = 1;
const MAX_GAMES = 5000;

/** Chiave di confronto del nome: "  Élodie " e "elodie" sono la stessa persona. */
export function nameKey(name) {
  return String(name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('it');
}

/** Costruisce il record di una partita finita (stato di gioco del motore + nomi dei posti). */
export function buildRecord(game, players, { at, roomCode }) {
  const nameOf = new Map(players.map((p) => [p.id, p.name]));
  const winnerParty = game.winner.party;
  return {
    at,
    room: roomCode,
    winner: winnerParty,
    reason: game.winner.reason,
    rounds: game.round,
    policies: { liberal: game.policies.liberal, fascist: game.policies.fascist },
    players: game.players.map((p) => ({
      name: nameOf.get(p.id) ?? p.id,
      role: p.role, // liberal | fascist | hitler
      won: (p.role === 'liberal' ? 'liberal' : 'fascist') === winnerParty,
    })),
  };
}

/** Calcola la classifica da un elenco di partite. */
export function computeLeaderboard(games) {
  const byKey = new Map();
  for (const g of games) {
    for (const p of g.players) {
      const key = nameKey(p.name);
      if (!key) continue;
      let r = byKey.get(key);
      if (!r) {
        r = { name: p.name, games: 0, wins: 0, asLiberal: 0, winsLiberal: 0, asFascist: 0, winsFascist: 0, asHitler: 0, winsHitler: 0, last: 0 };
        byKey.set(key, r);
      }
      if (g.at >= r.last) {
        r.last = g.at;
        r.name = p.name; // mostra l'ultima grafia usata
      }
      r.games += 1;
      if (p.won) r.wins += 1;
      if (p.role === 'liberal') {
        r.asLiberal += 1;
        if (p.won) r.winsLiberal += 1;
      } else if (p.role === 'hitler') {
        r.asHitler += 1;
        if (p.won) r.winsHitler += 1;
      } else {
        r.asFascist += 1;
        if (p.won) r.winsFascist += 1;
      }
    }
  }
  return [...byKey.values()]
    .sort((a, b) => b.wins - a.wins || b.wins / b.games - a.wins / a.games || b.games - a.games || a.name.localeCompare(b.name, 'it'))
    .map(({ last, ...r }) => r);
}

/** Riepilogo complessivo + ultime partite, quello che viene mandato ai client. */
export function summarize(games, { recent = 5 } = {}) {
  const liberalWins = games.filter((g) => g.winner === 'liberal').length;
  return {
    total: games.length,
    liberalWins,
    fascistWins: games.length - liberalWins,
    leaderboard: computeLeaderboard(games),
    recent: games
      .slice(-recent)
      .reverse()
      .map((g) => ({
        at: g.at,
        winner: g.winner,
        reason: g.reason,
        rounds: g.rounds,
        hitler: g.players.find((p) => p.role === 'hitler')?.name ?? null,
        fascists: g.players.filter((p) => p.role === 'fascist').map((p) => p.name),
      })),
  };
}

export class StatsStore {
  /** @param {string} [dir] cartella dei dati; vuota = solo memoria */
  constructor(dir = '') {
    this.dir = dir;
    this.file = dir ? join(dir, STATS_FILE) : '';
    this.games = dir ? this.#load() : [];
  }

  #load() {
    let raw;
    try {
      raw = readFileSync(this.file, 'utf8');
    } catch (err) {
      if (err.code !== 'ENOENT') console.error(`impossibile leggere ${this.file}`, err);
      return [];
    }
    try {
      const data = JSON.parse(raw);
      if (data?.version !== STATS_VERSION || !Array.isArray(data.games)) throw new Error('formato non riconosciuto');
      return data.games;
    } catch (err) {
      console.error(`${this.file} non valido, parto senza storico`, err);
      return [];
    }
  }

  add(record) {
    this.games.push(record);
    if (this.games.length > MAX_GAMES) this.games.splice(0, this.games.length - MAX_GAMES);
    this.#save();
  }

  summary() {
    return summarize(this.games);
  }

  #save() {
    if (!this.dir) return;
    try {
      mkdirSync(this.dir, { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      try {
        writeFileSync(tmp, JSON.stringify({ version: STATS_VERSION, games: this.games }), { mode: 0o600 });
        renameSync(tmp, this.file);
      } catch (err) {
        rmSync(tmp, { force: true });
        throw err;
      }
    } catch (err) {
      console.error(`salvataggio su ${this.file} fallito`, err);
    }
  }
}
