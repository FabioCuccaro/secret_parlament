import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FAIL_LIMIT, FORCE_AFTER_MS, HOST_GRACE_MS, STATUS } from '../../src/server/hub.js';
import { fakeConn, makeHub, roomWith, startPlaying } from './helpers.js';

describe('stanze', () => {
  it('crea una stanza con codice di 4 lettere e host', () => {
    const hub = makeHub();
    const c = fakeConn();
    hub.handle(c, { type: 'createRoom', name: '  Anna  ', password: 'abc' });
    const joined = c.last('joined');
    assert.match(joined.code, /^[A-Z]{4}$/);
    assert.match(joined.token, /^[a-f0-9]{48}$/);
    const st = c.last('state');
    assert.equal(st.room.status, STATUS.LOBBY);
    assert.equal(st.you.name, 'Anna');
    assert.equal(st.you.isHost, true);
    assert.equal(st.game, null);
  });

  it('non accetta password troppo corte o nomi vuoti', () => {
    const hub = makeHub();
    const c = fakeConn();
    hub.handle(c, { type: 'createRoom', name: 'Anna', password: 'a' });
    assert.equal(c.last().code, 'invalid_password');
    hub.handle(c, { type: 'createRoom', name: '   ', password: 'abc' });
    assert.equal(c.last().code, 'invalid_name');
    assert.equal(hub.rooms.size, 0);
  });

  it('richiede la password di creazione se configurata', () => {
    const hub = makeHub({ createPassword: 'admin' });
    const c = fakeConn();
    hub.handle(c, { type: 'createRoom', name: 'Anna', password: 'abc' });
    assert.equal(c.last().code, 'create_forbidden');
    hub.handle(c, { type: 'createRoom', name: 'Anna', password: 'abc', createPassword: 'admin' });
    assert.equal(c.last().type, 'state');
  });

  it('si entra con codice (anche minuscolo) e password; errore unico se sbagliati', () => {
    const hub = makeHub();
    const { code, host } = roomWith(hub, 1);
    const c = fakeConn('5.5.5.5');
    hub.handle(c, { type: 'joinRoom', code, password: 'sbagliata', name: 'Bruno' });
    assert.equal(c.last().code, 'wrong_credentials');
    hub.handle(c, { type: 'joinRoom', code: 'ZZZZ', password: 'segreta', name: 'Bruno' });
    assert.equal(c.last().code, 'wrong_credentials');
    hub.handle(c, { type: 'joinRoom', code: code.toLowerCase(), password: 'segreta', name: 'Bruno' });
    assert.equal(c.last('state').room.players.length, 2);
    assert.deepEqual(
      host.last('state').room.players.map((p) => p.name),
      ['Giocatore 1', 'Bruno'],
    );
  });

  it('blocca un IP dopo troppi tentativi falliti', () => {
    const hub = makeHub();
    const { code } = roomWith(hub, 1);
    const c = fakeConn('9.9.9.9');
    for (let i = 0; i < FAIL_LIMIT; i++) hub.handle(c, { type: 'joinRoom', code, password: 'no', name: 'X' });
    hub.handle(c, { type: 'joinRoom', code, password: 'segreta', name: 'X' });
    assert.equal(c.last().code, 'too_many_attempts');
    // un altro IP non è bloccato
    const d = fakeConn('8.8.8.8');
    hub.handle(d, { type: 'joinRoom', code, password: 'segreta', name: 'Y' });
    assert.equal(d.last().type, 'state');
    // dopo la finestra di tempo si può riprovare
    hub.advance(11 * 60_000);
    hub.handle(c, { type: 'joinRoom', code, password: 'segreta', name: 'X' });
    assert.equal(c.last().type, 'state');
  });

  it('nomi unici (senza distinzione maiuscole) e massimo 10 giocatori', () => {
    const hub = makeHub();
    const { code } = roomWith(hub, 10);
    const c = fakeConn();
    hub.handle(c, { type: 'joinRoom', code, password: 'segreta', name: 'giocatore 3' });
    assert.equal(c.last().code, 'name_taken');
    hub.handle(c, { type: 'joinRoom', code, password: 'segreta', name: 'Undicesimo' });
    assert.equal(c.last().code, 'room_full');
  });

  it('regola della casa: solo l\'host la imposta e solo lui la vede', () => {
    const hub = makeHub();
    const { conns, host } = roomWith(hub, 5);
    const ids = host.last('state').room.players.map((p) => p.id);
    hub.handle(conns[1], { type: 'setSameParty', playerIds: [ids[1], ids[2]] });
    assert.equal(conns[1].last().code, 'not_host');
    hub.handle(host, { type: 'setSameParty', playerIds: [ids[1], ids[1]] });
    assert.equal(host.last().code, 'invalid_target');
    hub.handle(host, { type: 'setSameParty', playerIds: [ids[1], ids[2]] });
    assert.deepEqual(host.last('state').sameParty, [ids[1], ids[2]]);
    assert.equal(conns[1].last('state').sameParty, null, 'gli altri non lo vedono');
    hub.handle(host, { type: 'setSameParty', playerIds: [] });
    assert.equal(host.last('state').sameParty, null);
  });

  it("solo l'host può iniziare, e solo con 5–10 giocatori", () => {
    const hub = makeHub();
    const { conns, host } = roomWith(hub, 4);
    hub.handle(host, { type: 'startGame' });
    assert.equal(host.last().code, 'invalid_player_count');
    const fifth = fakeConn();
    hub.handle(fifth, { type: 'joinRoom', code: host.last('joined').code, password: 'segreta', name: 'Quinto' });
    hub.handle(conns[1], { type: 'startGame' });
    assert.equal(conns[1].last().code, 'not_host');
    hub.handle(host, { type: 'startGame' });
    assert.equal(host.last().code, 'not_ready');
    const everyone = [...conns, fifth];
    for (const c of everyone) hub.handle(c, { type: 'setReady', ready: true });
    hub.handle(host, { type: 'startGame' });
    assert.equal(host.last('state').room.status, STATUS.SETUP);
    for (const c of everyone) assert.ok(c.last('state').game, 'ognuno riceve la sua vista');
    hub.handle(host, { type: 'beginGame' });
    assert.equal(host.last().code, 'not_confirmed');
    hub.handle(conns[1], { type: 'action', action: { type: 'vote', vote: true } });
    assert.equal(conns[1].last().code, 'no_game', 'niente azioni prima dell\'inizio');
    for (const c of everyone) hub.handle(c, { type: 'confirmRole' });
    assert.ok(host.last('state').room.players.every((p) => p.ack));
    hub.handle(conns[1], { type: 'beginGame' });
    assert.equal(conns[1].last().code, 'not_host');
    hub.handle(host, { type: 'beginGame' });
    assert.equal(host.last('state').room.status, STATUS.PLAYING);
  });

  it("chi esce dalla stanza libera il posto e l'host passa a un altro", () => {
    const hub = makeHub();
    const { conns, host, code } = roomWith(hub, 3);
    hub.handle(host, { type: 'leave' });
    assert.equal(host.last().type, 'left');
    const st = conns[1].last('state');
    assert.equal(st.room.players.length, 2);
    assert.equal(st.room.hostId, st.room.players[0].id);
    hub.handle(conns[1], { type: 'leave' });
    hub.handle(conns[2], { type: 'leave' });
    assert.equal(hub.rooms.has(code), false, 'stanza vuota eliminata');
  });

  it("l'host può espellere nella stanza d'attesa; il token espulso non vale più", () => {
    const hub = makeHub();
    const { conns, host, code } = roomWith(hub, 3);
    const victim = conns[2];
    const token = victim.last('joined').token;
    const victimId = victim.last('joined').playerId;
    hub.handle(conns[1], { type: 'kick', playerId: victimId });
    assert.equal(conns[1].last().code, 'not_host');
    hub.handle(host, { type: 'kick', playerId: victimId });
    assert.equal(victim.last().type, 'kicked');
    assert.equal(host.last('state').room.players.length, 2);
    const again = fakeConn();
    hub.handle(again, { type: 'resume', code, token });
    assert.equal(again.last().code, 'invalid_session');
  });

  it('ogni giocatore ha un simbolo diverso e può cambiarlo se libero', () => {
    const hub = makeHub();
    const { host, conns } = roomWith(hub, 3);
    const players = host.last('state').room.players;
    assert.equal(new Set(players.map((p) => p.emblem)).size, 3);
    const mine = players[0].emblem;
    const taken = players[1].emblem;
    hub.handle(host, { type: 'setEmblem', emblem: taken });
    assert.equal(host.last().code, 'emblem_taken');
    hub.handle(host, { type: 'setEmblem', emblem: 'non-esiste' });
    assert.equal(host.last().code, 'invalid_emblem');
    hub.handle(host, { type: 'setEmblem', emblem: 'penna' });
    assert.equal(conns[1].last('state').room.players[0].emblem, 'penna');
    hub.handle(conns[1], { type: 'setEmblem', emblem: mine });
    assert.equal(host.last('state').room.players[1].emblem, mine);
  });

  it('messaggi sconosciuti o fuori stanza danno errore senza far cadere il server', () => {
    const hub = makeHub();
    const c = fakeConn();
    hub.handle(c, { type: 'startGame' });
    assert.equal(c.last().code, 'not_in_room');
    hub.handle(c, { type: 'boh', ref: 7 });
    assert.equal(c.last().code, 'not_in_room');
    const { host } = roomWith(hub, 1);
    hub.handle(host, { type: 'boh', ref: 7 });
    assert.deepEqual([host.last().code, host.last().ref], ['unknown_message', 7]);
  });

  it('elimina le stanze rimaste senza nessuno connesso', () => {
    const hub = makeHub({ roomIdleMs: 60_000 });
    const { code, conns } = roomWith(hub, 2);
    hub.disconnect(conns[0]);
    hub.advance(120_000);
    hub.sweep();
    assert.ok(hub.rooms.has(code), 'qualcuno è ancora connesso');
    hub.disconnect(conns[1]);
    hub.advance(30_000);
    hub.sweep();
    assert.ok(hub.rooms.has(code), 'non ancora scaduta');
    hub.advance(31_000);
    hub.sweep();
    assert.equal(hub.rooms.has(code), false);
  });

  it('rispetta il numero massimo di stanze', () => {
    const hub = makeHub({ maxRooms: 1 });
    roomWith(hub, 1);
    const c = fakeConn();
    hub.handle(c, { type: 'createRoom', name: 'B', password: 'abc' });
    assert.equal(c.last().code, 'too_many_rooms');
  });
});

describe('riconnessione', () => {
  it('riprende il posto col token dopo una disconnessione, anche a partita iniziata', () => {
    const hub = makeHub();
    const { code, conns, host } = roomWith(hub, 5);
    startPlaying(hub, host, conns);
    const c = conns[3];
    const { token, playerId } = c.last('joined');
    const roleBefore = c.last('state').game.you.role;
    hub.disconnect(c);
    const offline = host.last('state').room.players.find((p) => p.id === playerId);
    assert.equal(offline.connected, false);

    const back = fakeConn();
    hub.handle(back, { type: 'resume', code, token });
    const st = back.last('state');
    assert.equal(st.you.id, playerId);
    assert.equal(st.game.you.role, roleBefore);
    assert.equal(host.last('state').room.players.find((p) => p.id === playerId).connected, true);
  });

  it('una seconda connessione con lo stesso token sostituisce la prima', () => {
    const hub = makeHub();
    const { code, conns } = roomWith(hub, 2);
    const old = conns[1];
    const { token } = old.last('joined');
    const fresh = fakeConn();
    hub.handle(fresh, { type: 'resume', code, token });
    assert.equal(old.last().type, 'replaced');
    assert.equal(old.closed.code, 4001);
    hub.handle(old, { type: 'leave' });
    assert.equal(old.last().code, 'not_in_room');
    // la vecchia connessione che si chiude non mette offline quella nuova
    hub.disconnect(old);
    assert.equal(fresh.last('state').room.players[1].connected, true);
  });

  it('token sbagliato o malformato: sessione non valida', () => {
    const hub = makeHub();
    const { code } = roomWith(hub, 1);
    const c = fakeConn();
    hub.handle(c, { type: 'resume', code, token: 'a'.repeat(48) });
    assert.equal(c.last().code, 'invalid_session');
    hub.handle(c, { type: 'resume', code, token: { $ne: null } });
    assert.equal(c.last().code, 'invalid_session');
  });

  it('a partita iniziata ci si può riprendere un posto offline con nome e password', () => {
    const hub = makeHub();
    const { code, conns, host } = roomWith(hub, 5);
    startPlaying(hub, host, conns);
    const lost = conns[2];
    const oldToken = lost.last('joined').token;
    const id = lost.last('joined').playerId;

    const other = fakeConn();
    hub.handle(other, { type: 'joinRoom', code, password: 'segreta', name: 'Giocatore 3' });
    assert.equal(other.last().code, 'name_taken', 'il posto è ancora connesso');
    hub.handle(other, { type: 'joinRoom', code, password: 'segreta', name: 'Nuovo' });
    assert.equal(other.last().code, 'game_in_progress');

    hub.disconnect(lost);
    hub.handle(other, { type: 'joinRoom', code, password: 'segreta', name: 'giocatore 3' });
    assert.equal(other.last('joined').playerId, id);
    assert.notEqual(other.last('joined').token, oldToken, 'nuovo token');
    const c = fakeConn();
    hub.handle(c, { type: 'resume', code, token: oldToken });
    assert.equal(c.last().code, 'invalid_session');
  });

  it('a partita in corso uscire non toglie il posto', () => {
    const hub = makeHub();
    const { code, conns, host } = roomWith(hub, 5);
    startPlaying(hub, host, conns);
    const { token } = conns[1].last('joined');
    hub.handle(conns[1], { type: 'leave' });
    assert.equal(host.last('state').room.players.length, 5);
    const back = fakeConn();
    hub.handle(back, { type: 'resume', code, token });
    assert.ok(back.last('state').game);
  });
});

describe('giocatori assenti e host', () => {
  it('passa l’host al primo giocatore connesso dopo il periodo di tolleranza', () => {
    const hub = makeHub();
    const { conns, room } = roomWith(hub, 3);
    hub.disconnect(conns[0]);
    hub.advance(HOST_GRACE_MS - 1000);
    hub.tick();
    assert.equal(room.hostId, room.players[0].id);
    hub.advance(1000);
    hub.tick();
    assert.equal(room.hostId, room.players[1].id);
    assert.equal(conns[1].last('state').you.isHost, true);
    assert.equal(conns[1].sent.some((m) => m.type === 'notice' && m.code === 'host_changed'), true);
    // chi rientra non riprende il ruolo
    const back = fakeConn();
    hub.handle(back, { type: 'joinRoom', code: room.code, password: 'segreta', name: 'Giocatore 1' });
    assert.equal(back.last('state').you.isHost, false);
  });

  it('non cambia host se la riconnessione avviene in tempo', () => {
    const hub = makeHub();
    const { conns, room } = roomWith(hub, 2);
    hub.disconnect(conns[0]);
    hub.advance(HOST_GRACE_MS - 1);
    hub.handle(fakeConn(), { type: 'joinRoom', code: room.code, password: 'segreta', name: 'Giocatore 1' });
    hub.advance(HOST_GRACE_MS);
    hub.tick();
    assert.equal(room.hostId, room.players[0].id);
  });

  function playing(n = 5) {
    const hub = makeHub();
    const r = roomWith(hub, n);
    startPlaying(hub, r.host, r.conns);
    return { hub, ...r };
  }

  it('l’host non può forzare chi è online o offline da poco', () => {
    const { hub, host, conns, room } = playing();
    const id = room.players[1].id;
    hub.handle(host, { type: 'forceMove', playerId: id });
    assert.equal(host.last().code, 'not_absent');
    hub.disconnect(conns[1]);
    hub.advance(FORCE_AFTER_MS - 1);
    hub.handle(host, { type: 'forceMove', playerId: id });
    assert.equal(host.last().code, 'not_absent');
    hub.handle(conns[2], { type: 'forceMove', playerId: id });
    assert.equal(conns[2].last().code, 'not_host');
  });

  it('segnala canForce agli altri dopo il tempo e gioca una mossa neutra al posto dell’assente', () => {
    const { hub, host, conns, room } = playing();
    const pres = room.game.presidentId;
    const idx = room.players.findIndex((p) => p.id === pres);
    // il Presidente sparisce (se è l'host, il test usa un altro giocatore come host dopo il passaggio)
    hub.disconnect(conns[idx]);
    hub.advance(HOST_GRACE_MS);
    hub.tick();
    const hostConn = conns[room.players.findIndex((p) => p.id === room.hostId)];
    const view = hostConn.last('state');
    assert.equal(view.room.players[idx].canForce, true);
    assert.equal(view.room.players[idx].connected, false);
    hostConn.clear();
    hub.handle(hostConn, { type: 'forceMove', playerId: pres });
    assert.equal(hostConn.last('error'), undefined);
    assert.equal(room.game.phase, 'election');
    assert.equal(hostConn.sent.some((m) => m.type === 'notice' && m.code === 'forced' && m.playerId === pres), true);
  });

  it('vota Nein per l’assente e non rivela nulla di segreto', () => {
    const { hub, conns, room } = playing();
    const absent = room.players[4];
    const pres = room.players.find((p) => p.id === room.game.presidentId);
    const nominee = room.players.find((p) => p.id !== pres.id && p !== absent);
    hub.handle(conns[room.players.indexOf(pres)], { type: 'action', action: { type: 'nominate', targetId: nominee.id } });
    const absentIdx = room.players.indexOf(absent);
    if (absent === pres || absent === nominee) return; // caso non rilevante con questo seme
    hub.disconnect(conns[absentIdx]);
    hub.advance(HOST_GRACE_MS);
    hub.tick();
    const hostConn = conns[room.players.findIndex((p) => p.id === room.hostId)];
    hub.handle(hostConn, { type: 'forceMove', playerId: absent.id });
    assert.equal(room.game.votes[absent.id], false);
    for (const m of hostConn.sent) assert.equal(JSON.stringify(m).includes('"hand"'), false);
  });

  it('con partita bloccata l’host può tornare alla sala solo se qualcuno è assente da un po’', () => {
    const { hub, host, conns, room } = playing();
    hub.handle(host, { type: 'returnToLobby' });
    assert.equal(host.last().code, 'game_in_progress');
    hub.disconnect(conns[3]);
    hub.advance(FORCE_AFTER_MS);
    hub.handle(host, { type: 'returnToLobby' });
    assert.equal(room.status, STATUS.LOBBY);
    assert.equal(room.game, null);
  });

  it('in fase ruoli l’host può saltare chi è offline', () => {
    const hub = makeHub();
    const { host, conns, room } = roomWith(hub, 5);
    for (const c of conns) hub.handle(c, { type: 'setReady', ready: true });
    hub.handle(host, { type: 'startGame' });
    for (const c of conns.slice(0, 4)) hub.handle(c, { type: 'confirmRole' });
    hub.disconnect(conns[4]);
    hub.advance(FORCE_AFTER_MS);
    hub.handle(host, { type: 'beginGame' });
    assert.equal(host.last().code, 'not_confirmed');
    hub.handle(host, { type: 'forceMove', playerId: room.players[4].id });
    hub.handle(host, { type: 'beginGame' });
    assert.equal(room.status, STATUS.PLAYING);
  });
});
