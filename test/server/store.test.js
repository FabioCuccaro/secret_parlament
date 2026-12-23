import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { FileStore } from '../../src/server/store.js';
import { loadConfig } from '../../src/server/config.js';
import { fakeConn, makeHub, roomWith } from './helpers.js';

let dir;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'parliament-store-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('salvataggio su file', () => {
  it('DATA_DIR entra nella configurazione', () => {
    assert.equal(loadConfig({}).dataDir, '');
    assert.equal(loadConfig({ DATA_DIR: '/data' }).dataDir, '/data');
  });

  it('dopo un riavvio la partita riprende: password, token e stato di gioco', () => {
    const hub = makeHub({ store: new FileStore(dir) });
    const { code, conns } = roomWith(hub, 5);
    hub.handle(conns[0], { type: 'setReady', ready: true });
    for (const c of conns) hub.handle(c, { type: 'setReady', ready: true });
    hub.handle(conns[0], { type: 'startGame' });
    for (const c of conns) hub.handle(c, { type: 'confirmRole' });
    hub.handle(conns[0], { type: 'beginGame' });
    hub.flush();
    const before = conns[1].last('state');
    const token = conns[1].last('joined').token;

    // "riavvio": nuovo Hub sullo stesso file
    const hub2 = makeHub({ store: new FileStore(dir) });
    assert.equal(hub2.rooms.size, 1);
    const c = fakeConn();
    hub2.handle(c, { type: 'resume', code, token });
    const after = c.last('state');
    assert.equal(after.room.status, 'playing');
    assert.deepEqual(after.game, before.game);
    assert.equal(after.you.name, before.you.name);

    // la password della stanza vale ancora
    const j = fakeConn();
    hub2.handle(j, { type: 'joinRoom', code, password: 'segreta', name: 'Giocatore 3' });
    assert.ok(j.last('joined'));
    const bad = fakeConn();
    hub2.handle(bad, { type: 'joinRoom', code, password: 'sbagliata', name: 'Altro' });
    assert.equal(bad.last('error').code, 'wrong_credentials');
  });

  it('salva anche la chiusura di una stanza', () => {
    const hub = makeHub({ store: new FileStore(dir) });
    const { conns } = roomWith(hub, 1);
    hub.flush();
    assert.equal(new FileStore(dir).load().length, 1);
    hub.handle(conns[0], { type: 'leave' }); // ultima persona: la stanza si chiude
    hub.flush();
    assert.equal(new FileStore(dir).load().length, 0);
  });

  it('scrive da solo dopo un\'azione, senza lasciare file temporanei', async () => {
    const hub = makeHub({ store: new FileStore(dir) });
    roomWith(hub, 2);
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
    assert.equal(JSON.parse(readFileSync(join(dir, 'rooms.json'), 'utf8')).rooms.length, 1);
    assert.deepEqual(readdirSync(dir), ['rooms.json']);
  });

  it('file mancante, corrotto o di altro formato: si parte da zero senza errori', () => {
    const store = new FileStore(dir);
    assert.deepEqual(store.load(), []);
    writeFileSync(join(dir, 'rooms.json'), '{non json');
    assert.deepEqual(store.load(), []);
    writeFileSync(join(dir, 'rooms.json'), JSON.stringify({ version: 99, rooms: [{}] }));
    assert.deepEqual(store.load(), []);
    assert.equal(makeHub({ store }).rooms.size, 0);
  });

  it('cartella non scrivibile: non blocca il gioco', () => {
    const file = join(dir, 'fileNonCartella');
    writeFileSync(file, 'x');
    const hub = makeHub({ store: new FileStore(join(file, 'sotto')) });
    roomWith(hub, 2);
    assert.doesNotThrow(() => hub.flush());
    assert.ok(existsSync(file));
  });

  it('senza DATA_DIR non scrive nulla', () => {
    const hub = makeHub();
    roomWith(hub, 2);
    hub.flush();
    assert.deepEqual(readdirSync(dir), []);
  });
});
