// Salvataggio delle stanze su file JSON (scrittura atomica: file temporaneo + rename),
// così un riavvio del container non fa perdere le partite.

import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const STORE_FILE = 'rooms.json';
export const STORE_VERSION = 1;

export class FileStore {
  /** @param {string} dir cartella dei dati (es. /data) */
  constructor(dir, name = STORE_FILE) {
    this.dir = dir;
    this.file = join(dir, name);
  }

  /** Legge le stanze salvate; [] se il file manca o è illeggibile (senza bloccare l'avvio). */
  load() {
    let raw;
    try {
      raw = readFileSync(this.file, 'utf8');
    } catch (err) {
      if (err.code !== 'ENOENT') console.error(`impossibile leggere ${this.file}`, err);
      return [];
    }
    try {
      const data = JSON.parse(raw);
      if (data?.version !== STORE_VERSION || !Array.isArray(data.rooms)) throw new Error('formato non riconosciuto');
      return data.rooms;
    } catch (err) {
      console.error(`${this.file} non valido, parto senza partite salvate`, err);
      return [];
    }
  }

  /** Scrittura atomica: un crash a metà lascia intatto il file precedente. */
  save(rooms) {
    try {
      mkdirSync(this.dir, { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      try {
        writeFileSync(tmp, JSON.stringify({ version: STORE_VERSION, savedAt: Date.now(), rooms }), { mode: 0o600 });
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
