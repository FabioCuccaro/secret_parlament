// Stanze dei giochi di carte di Haraki (Lanterne, Sincro). Separate da quelle di
// Secret Parliament (hub.js): stessa idea di stanza con codice e password.
// Lo stato completo resta qui: ai client va solo view(stato, giocatore).

import { randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import { GAMES, GameError } from '../games/index.js';
import { ProtocolError, cleanCode, cleanName, cleanPassword, cleanPlayerId, cleanToken } from './protocol.js';
import { FAIL_LIMIT, FAIL_WINDOW_MS } from './hub.js';

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

const fail = (code, message) => {
  throw new GameError(code, message);
};
const hashPassword = (pw, salt = randomBytes(16)) => ({ salt: salt.toString('hex'), hash: scryptSync(pw, salt, 32).toString('hex') });
const checkPassword = (pw, { salt, hash }) => timingSafeEqual(scryptSync(pw, Buffer.from(salt, 'hex'), 32), Buffer.from(hash, 'hex'));
const sameText = (a, b) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export class CardHub {
  #saveScheduled = false;

  /**
   * @param {object} [opts]
   * @param {import('./hub.js').Hub} [opts.parliament] per non assegnare due volte lo stesso codice
   */
  constructor({ maxRooms = 50, roomIdleMs = 12 * 3_600_000, createPassword = '', now = Date.now, rand = randomInt, store = null, parliament = null } = {}) {
    Object.assign(this, { maxRooms, roomIdleMs, createPassword, now, rand, store, parliament });
    this.rooms = new Map();
    this.failures = new Map();
    for (const r of store?.load() ?? []) {
      if (!r?.code || !GAMES[r.gameId] || !Array.isArray(r.players)) continue;
      this.rooms.set(r.code, { ...r, players: r.players.map((p) => ({ ...p, conn: null })), lastActivity: now() });
    }
  }

  flush() {
    this.#saveScheduled = false;
    this.store?.save([...this.rooms.values()].map((r) => ({ ...r, players: r.players.map(({ conn, ...p }) => p) })));
  }

  #changed() {
    if (!this.store || this.#saveScheduled) return;
    this.#saveScheduled = true;
    setImmediate(() => this.#saveScheduled && this.flush());
  }

  handle(conn, msg) {
    try {
      this.#dispatch(conn, msg);
    } catch (err) {
      if (err instanceof GameError || err instanceof ProtocolError) conn.send({ type: 'error', code: err.code, message: err.message });
      else {
        console.error('errore interno', err);
        conn.send({ type: 'error', code: 'internal_error', message: 'errore interno del server' });
      }
    }
  }

  disconnect(conn) {
    const s = conn.session;
    if (!s) return;
    conn.session = null;
    const room = this.rooms.get(s.code);
    const player = room?.players.find((p) => p.id === s.playerId);
    if (!player || player.conn !== conn) return;
    player.conn = null;
    room.lastActivity = this.now();
    this.#broadcast(room);
  }

  sweep() {
    const now = this.now();
    for (const [code, room] of this.rooms) {
      if (!room.players.some((p) => p.conn) && now - room.lastActivity > this.roomIdleMs) {
        this.rooms.delete(code);
        this.#changed();
      }
    }
    for (const [ip, times] of this.failures) {
      if (!times.some((t) => now - t < FAIL_WINDOW_MS)) this.failures.delete(ip);
    }
  }

  // ------------------------------------------------------------ tentativi

  #recent(ip) {
    return (this.failures.get(ip) ?? []).filter((t) => this.now() - t < FAIL_WINDOW_MS);
  }
  #checkRate(ip) {
    if (this.#recent(ip).length >= FAIL_LIMIT) fail('too_many_attempts', 'troppi tentativi, riprova tra qualche minuto');
  }
  #recordFailure(ip) {
    this.failures.set(ip, [...this.#recent(ip), this.now()]);
  }

  /** Dall'ingresso di Haraki: a quale gioco porta questa coppia codice + password? */
  locate(ip, code, password) {
    this.#checkRate(ip);
    const c = cleanCode(code);
    const pw = typeof password === 'string' && password.length <= 200 ? password : '';
    const room = this.rooms.get(c);
    if (room && checkPassword(pw, room.password)) return room.gameId;
    if (this.parliament?.checkCredentials(c, pw)) return 'parliament';
    this.#recordFailure(ip);
    return fail('wrong_credentials', 'codice stanza o password errati');
  }

  // ------------------------------------------------------------ messaggi

  #dispatch(conn, msg) {
    if (msg.type === 'createRoom') return this.#create(conn, msg);
    if (msg.type === 'joinRoom') return this.#join(conn, msg);
    if (msg.type === 'resume') return this.#resume(conn, msg);
    if (msg.type === 'ping') return conn.send({ type: 'pong' });
    const s = conn.session;
    const room = s && this.rooms.get(s.code);
    const player = room?.players.find((p) => p.id === s.playerId);
    if (!player || player.conn !== conn) fail('not_in_room', 'non sei in una stanza');
    room.lastActivity = this.now();
    const host = () => room.hostId === player.id || fail('not_host', "solo l'host può farlo");
    const game = GAMES[room.gameId];
    switch (msg.type) {
      case 'leave':
        conn.session = null;
        player.conn = null;
        if (room.status === 'lobby') this.#remove(room, player);
        conn.send({ type: 'left' });
        break;
      case 'kick': {
        host();
        if (room.status !== 'lobby') fail('game_in_progress', 'non si può espellere durante la partita');
        const target = room.players.find((p) => p.id === cleanPlayerId(msg.playerId));
        if (!target || target === player) fail('invalid_target', 'giocatore non valido');
        if (target.conn) {
          target.conn.session = null;
          target.conn.send({ type: 'kicked' });
        }
        this.#remove(room, target);
        break;
      }
      case 'settings':
        host();
        if (room.status !== 'lobby') fail('game_in_progress', 'la partita è già iniziata');
        room.options = { sixth: msg.sixth === true };
        break;
      case 'start': {
        host();
        if (room.status !== 'lobby') fail('game_in_progress', 'la partita è già iniziata');
        const n = room.players.length;
        const { minPlayers, maxPlayers } = game.info;
        if (n < minPlayers || n > maxPlayers) fail('invalid_player_count', `servono da ${minPlayers} a ${maxPlayers} giocatori (ora ${n})`);
        room.state = game.create({ playerIds: room.players.map((p) => p.id), options: room.options, rand: this.rand });
        room.status = 'playing';
        room.gameNumber += 1;
        break;
      }
      case 'toLobby':
        host();
        room.state = null;
        room.status = 'lobby';
        break;
      case 'action': {
        if (room.status !== 'playing') fail('no_game', 'nessuna partita in corso');
        if (!msg.action || typeof msg.action !== 'object') fail('invalid_action', 'azione mancante');
        game.act(room.state, player.id, msg.action, this.rand);
        if (room.state.over) room.status = 'finished';
        break;
      }
      default:
        fail('unknown_message', 'messaggio sconosciuto');
    }
    this.#broadcast(room);
  }

  #create(conn, msg) {
    this.#checkRate(conn.ip);
    if (this.createPassword && !(typeof msg.createPassword === 'string' && sameText(msg.createPassword, this.createPassword))) {
      this.#recordFailure(conn.ip);
      fail('create_forbidden', 'password per creare stanze errata');
    }
    if (!Object.hasOwn(GAMES, msg.game)) fail('invalid_game', 'gioco sconosciuto');
    const name = cleanName(msg.name);
    const password = cleanPassword(msg.password);
    this.sweep();
    if (this.rooms.size >= this.maxRooms) fail('too_many_rooms', 'troppe stanze aperte, riprova più tardi');
    let code;
    do code = Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
    while (this.rooms.has(code) || this.parliament?.rooms.has(code));
    const room = { code, gameId: msg.game, password: hashPassword(password), players: [], hostId: null, status: 'lobby', options: { sixth: false }, state: null, gameNumber: 0, lastActivity: this.now() };
    this.rooms.set(code, room);
    const player = this.#add(room, name);
    room.hostId = player.id;
    this.#attach(conn, room, player);
  }

  #join(conn, msg) {
    this.#checkRate(conn.ip);
    const code = cleanCode(msg.code);
    const pw = typeof msg.password === 'string' && msg.password.length <= 200 ? msg.password : '';
    const room = this.rooms.get(code);
    if (!room || !checkPassword(pw, room.password)) {
      this.#recordFailure(conn.ip);
      fail('wrong_credentials', 'codice stanza o password errati');
    }
    const name = cleanName(msg.name);
    let player = room.players.find((p) => p.name.toLocaleLowerCase('it') === name.toLocaleLowerCase('it'));
    if (player) {
      if (player.conn) fail('name_taken', 'nome già usato in questa stanza');
      player.token = randomBytes(24).toString('hex');
    } else {
      if (room.status !== 'lobby') fail('game_in_progress', 'la partita è già iniziata');
      const max = GAMES[room.gameId].info.maxPlayers;
      if (room.players.length >= max) fail('room_full', `la stanza è piena (massimo ${max})`);
      player = this.#add(room, name);
    }
    this.#attach(conn, room, player);
  }

  #resume(conn, msg) {
    const room = this.rooms.get(cleanCode(msg.code));
    const token = cleanToken(msg.token);
    const player = room?.players.find((p) => sameText(p.token, token));
    if (!player) fail('invalid_session', 'sessione scaduta, rientra con codice e password');
    this.#attach(conn, room, player);
  }

  #add(room, name) {
    const player = { id: randomBytes(4).toString('hex'), name, token: randomBytes(24).toString('hex'), conn: null };
    room.players.push(player);
    return player;
  }

  #attach(conn, room, player) {
    if (conn.session) this.disconnect(conn);
    const old = player.conn;
    if (old && old !== conn) {
      old.session = null;
      old.send({ type: 'replaced' });
      old.close?.(4001, 'replaced');
    }
    player.conn = conn;
    conn.session = { code: room.code, playerId: player.id };
    room.lastActivity = this.now();
    conn.send({ type: 'joined', code: room.code, token: player.token, playerId: player.id });
    this.#broadcast(room);
  }

  #remove(room, player) {
    room.players = room.players.filter((p) => p !== player);
    player.token = '';
    if (!room.players.length) this.rooms.delete(room.code);
    else if (room.hostId === player.id) room.hostId = (room.players.find((p) => p.conn) ?? room.players[0]).id;
  }

  #broadcast(room) {
    this.#changed();
    const pub = {
      code: room.code,
      game: room.gameId,
      hostId: room.hostId,
      status: room.status,
      options: room.options,
      gameNumber: room.gameNumber,
      players: room.players.map((p) => ({ id: p.id, name: p.name, connected: Boolean(p.conn) })),
    };
    for (const p of room.players) {
      if (!p.conn) continue;
      p.conn.send({ type: 'state', you: { id: p.id }, room: pub, game: room.state ? GAMES[room.gameId].view(room.state, p.id) : null });
    }
  }
}
