// Gestione delle stanze, indipendente dal trasporto. Ogni "connessione" è un
// oggetto con `send(obj)` e `close(code, reason)` e un campo `ip`: in
// produzione è un WebSocket, nei test un oggetto finto.
//
// Lo stato di gioco completo (con ruoli e mazzo) non esce mai da qui: ai
// client si inviano solo getPlayerView() e i dati pubblici della stanza.

import { randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import {
  MAX_PLAYERS,
  MIN_PLAYERS,
  ACTION,
  PHASE,
  RuleError,
  applyAction,
  availableActions,
  buildReplay,
  createGame,
  getPlayerView,
  getPublicView,
  makeRecord,
} from '../engine/index.js';
import { EMBLEMS, ProtocolError, cleanAction, cleanCode, cleanEmblem, cleanName, cleanPassword, cleanPlayerId, cleanToken } from './protocol.js';
import { StatsStore, buildRecord } from './stats.js';

const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // niente I e O, si confondono
const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';

export const STATUS = Object.freeze({ LOBBY: 'lobby', SETUP: 'setup', PLAYING: 'playing', FINISHED: 'finished' });

// Limite ai tentativi falliti (password o codice sbagliati) per indirizzo IP.
export const FAIL_LIMIT = 10;
export const FAIL_WINDOW_MS = 10 * 60_000;

// Schermi "tavolo" (PC, TV, condivisione su Discord) collegati a una stanza:
// ricevono solo la vista pubblica, mai ruoli o carte.
export const MAX_TABLES_PER_ROOM = 4;

// Giocatori assenti: se l'host resta offline per HOST_GRACE_MS il ruolo passa al
// primo giocatore connesso; dopo FORCE_AFTER_MS offline l'host può far giocare
// al posto di un assente una mossa neutra (vedi #forceMove).
export const HOST_GRACE_MS = 60_000;
export const FORCE_AFTER_MS = 45_000;

class HubError extends Error {
  constructor(code, message) {
    super(message ?? code);
    this.code = code;
  }
}
const fail = (code, message) => {
  throw new HubError(code, message);
};

function randomString(chars, len) {
  let s = '';
  for (let i = 0; i < len; i++) s += chars[randomInt(chars.length)];
  return s;
}

function hashPassword(password, salt = randomBytes(16)) {
  return { salt, hash: scryptSync(password, salt, 32) };
}

function checkPassword(password, { salt, hash }) {
  return timingSafeEqual(scryptSync(password, salt, 32), hash);
}

function sameText(a, b) {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export class Hub {
  #saveScheduled = false;

  /**
   * @param {object} [opts]
   * @param {number} [opts.maxRooms]
   * @param {number} [opts.roomIdleMs]
   * @param {string} [opts.createPassword] se impostata, serve per creare stanze
   * @param {() => number} [opts.now]
   * @param {() => number} [opts.seed] seme delle partite (per test riproducibili)
   * @param {boolean} [opts.debug] modalità di prova: una persona può controllare tutti i posti
   */
  constructor({ maxRooms = 50, roomIdleMs = 12 * 3_600_000, createPassword = '', now = Date.now, seed, debug = false, store = null, stats = null } = {}) {
    this.stats = stats ?? new StatsStore(); // storico partite (in memoria se non data)
    this.debug = debug;
    this.store = store; // opzionale: { load(), save(rooms) }, vedi store.js
    this.rooms = new Map(); // codice -> stanza
    this.maxRooms = maxRooms;
    this.roomIdleMs = roomIdleMs;
    this.createPassword = createPassword;
    this.now = now;
    this.seed = seed ?? (() => randomInt(2 ** 31));
    this.failures = new Map(); // ip -> [timestamp]
    if (store) this.#restore(store.load());
  }

  /** Vero se codice e password aprono una stanza (serve all'ingresso di Haraki). */
  checkCredentials(code, password) {
    const room = this.rooms.get(code);
    return Boolean(room && checkPassword(password, room.password));
  }

  // ------------------------------------------------------------ persistenza

  /** Stato salvabile delle stanze (solo JSON: niente connessioni). */
  snapshot() {
    return [...this.rooms.values()].map((room) => ({
      code: room.code,
      password: { salt: room.password.salt.toString('hex'), hash: room.password.hash.toString('hex') },
      players: room.players.map(({ conn, ...p }) => p),
      hostId: room.hostId,
      sameParty: room.sameParty,
      status: room.status,
      game: room.game,
      record: room.record ?? null,
      gameNumber: room.gameNumber,
      debug: room.debug,
      tableToken: room.tableToken,
    }));
  }

  #restore(saved) {
    for (const r of saved) {
      try {
        if (!r?.code || !Array.isArray(r.players) || !r.players.length || this.rooms.has(r.code)) continue;
        this.rooms.set(r.code, {
          ...r,
          password: { salt: Buffer.from(r.password.salt, 'hex'), hash: Buffer.from(r.password.hash, 'hex') },
          players: r.players.map((p) => ({ ...p, conn: null, offlineSince: this.now(), forceNotified: false })),
          debug: Boolean(r.debug && this.debug),
          lastActivity: this.now(), // l'attesa prima della pulizia riparte dal riavvio
          tables: new Set(),
        });
      } catch (err) {
        console.error(`stanza ${r?.code} non ripristinabile, saltata`, err);
      }
    }
  }

  /** Salva subito (sincrono). Chiamato dopo ogni modifica e allo spegnimento. */
  flush() {
    this.#saveScheduled = false;
    this.store?.save(this.snapshot());
  }

  // Più modifiche nello stesso ciclo (es. broadcast + chiusura) producono una sola scrittura.
  #changed() {
    if (!this.store || this.#saveScheduled) return;
    this.#saveScheduled = true;
    setImmediate(() => {
      if (this.#saveScheduled) this.flush();
    });
  }

  // ---------------------------------------------------------------- ingresso

  /** Gestisce un messaggio già decodificato. Non lancia mai: gli errori vanno al client. */
  handle(conn, msg) {
    try {
      this.#dispatch(conn, msg);
    } catch (err) {
      if (err instanceof HubError || err instanceof ProtocolError || err instanceof RuleError) {
        this.#send(conn, { type: 'error', code: err.code, message: err.message, ...(msg?.ref ? { ref: msg.ref } : {}) });
      } else {
        console.error('errore interno', err);
        this.#send(conn, { type: 'error', code: 'internal_error', message: 'errore interno del server' });
      }
    }
  }

  /** Il client si è disconnesso: il posto resta, il giocatore risulta offline. */
  disconnect(conn) {
    if (conn.table) {
      this.rooms.get(conn.table)?.tables.delete(conn);
      conn.table = null;
    }
    const session = conn.session;
    if (!session) return;
    conn.session = null;
    const room = this.rooms.get(session.code);
    const player = room?.players.find((p) => p.id === session.playerId);
    if (!player || player.conn !== conn) return;
    player.conn = null;
    player.offlineSince = this.now();
    room.lastActivity = this.now();
    this.#broadcast(room);
  }

  /**
   * Da chiamare ogni pochi secondi: passa l'host se è offline da troppo e
   * avvisa tutti quando un assente diventa "sbloccabile".
   */
  tick() {
    const now = this.now();
    for (const room of this.rooms.values()) {
      let changed = false;
      const host = room.players.find((p) => p.id === room.hostId);
      if (host && !host.conn && !host.bot && host.offlineSince != null && now - host.offlineSince >= HOST_GRACE_MS) {
        const next = room.players.find((p) => p.conn && p.id !== host.id);
        if (next) {
          room.hostId = next.id;
          changed = true;
          this.#notify(room, { code: 'host_changed', playerId: next.id });
        }
      }
      for (const p of room.players) {
        const can = this.#forceable(p);
        if (can !== Boolean(p.forceNotified)) {
          p.forceNotified = can;
          changed = true;
        }
      }
      if (changed) this.#broadcast(room);
    }
  }

  #forceable(p) {
    return !p.conn && !p.bot && p.offlineSince != null && this.now() - p.offlineSince >= FORCE_AFTER_MS;
  }

  #notify(room, notice) {
    const msg = { type: 'notice', ...notice };
    for (const p of room.players) if (p.conn) this.#send(p.conn, msg);
    for (const t of room.tables) this.#send(t, msg);
  }

  /** Elimina le stanze senza nessuno connesso da troppo tempo. */
  sweep() {
    const now = this.now();
    for (const [code, room] of this.rooms) {
      const anyoneOnline = room.players.some((p) => p.conn);
      if (!anyoneOnline && now - room.lastActivity > this.roomIdleMs) this.#closeRoom(room);
    }
    for (const [ip, times] of this.failures) {
      const recent = times.filter((t) => now - t < FAIL_WINDOW_MS);
      if (recent.length) this.failures.set(ip, recent);
      else this.failures.delete(ip);
    }
  }

  #dispatch(conn, msg) {
    switch (msg.type) {
      case 'createRoom':
        return this.#createRoom(conn, msg);
      case 'joinRoom':
        return this.#joinRoom(conn, msg);
      case 'resume':
        return this.#resume(conn, msg);
      case 'watchRoom':
        return this.#watchRoom(conn, msg);
      case 'unwatch':
        this.disconnect(conn);
        return this.#send(conn, { type: 'left' });
      case 'ping':
        return this.#send(conn, { type: 'pong' });
      case 'getReplay':
        if (conn.table && !conn.session) return this.#sendReplay(conn, this.rooms.get(conn.table));
    }
    const { room, player } = this.#current(conn);
    room.lastActivity = this.now();
    switch (msg.type) {
      case 'getStats':
        return this.#send(conn, { type: 'stats', ...this.stats.summary() });
      case 'leave':
        return this.#leave(room, player);
      case 'kick':
        return this.#kick(room, player, msg);
      case 'setEmblem':
        return this.#setEmblem(room, player, msg);
      case 'setReady':
        return this.#setReady(room, player, msg);
      case 'setSameParty':
        return this.#setSameParty(room, player, msg);
      case 'startGame':
        return this.#startGame(room, player);
      case 'confirmRole':
        return this.#confirmRole(room, player);
      case 'beginGame':
        return this.#beginGame(room, player);
      case 'returnToLobby':
        return this.#returnToLobby(room, player);
      case 'forceMove':
        return this.#forceMove(room, player, msg);
      case 'getReplay':
        return this.#sendReplay(conn, room);
      case 'action':
        return this.#action(room, player, msg);
      case 'debugAddPlayers':
        return this.#debugAddPlayers(room, player, msg);
      case 'debugAs':
        return this.#debugAs(room, player, msg);
      default:
        fail('unknown_message', 'messaggio sconosciuto');
    }
  }

  // ------------------------------------------------------------ stanze e posti

  #createRoom(conn, msg) {
    this.#checkRateLimit(conn);
    if (this.createPassword && !(typeof msg.createPassword === 'string' && sameText(msg.createPassword, this.createPassword))) {
      this.#recordFailure(conn);
      fail('create_forbidden', 'password per creare stanze errata');
    }
    const name = cleanName(msg.name);
    const password = cleanPassword(msg.password);
    this.sweep();
    if (this.rooms.size >= this.maxRooms) fail('too_many_rooms', 'troppe stanze aperte, riprova più tardi');
    let code;
    do code = randomString(CODE_LETTERS, 4);
    while (this.rooms.has(code) || this.codeTaken?.(code));
    const room = {
      code,
      password: hashPassword(password),
      players: [],
      hostId: null,
      sameParty: null,
      status: STATUS.LOBBY,
      game: null,
      record: null,
      gameNumber: 0,
      debug: this.debug && msg.debug === true,
      lastActivity: this.now(),
      tables: new Set(),
      tableToken: randomBytes(24).toString('hex'),
    };
    this.rooms.set(code, room);
    const player = this.#addPlayer(room, name);
    room.hostId = player.id;
    this.#attach(conn, room, player);
  }

  #joinRoom(conn, msg) {
    this.#checkRateLimit(conn);
    const code = cleanCode(msg.code);
    const password = typeof msg.password === 'string' ? msg.password : '';
    const room = this.rooms.get(code);
    // Stesso errore per codice inesistente e password sbagliata.
    if (!room || password.length > 200 || !checkPassword(password, room.password)) {
      this.#recordFailure(conn);
      fail('wrong_credentials', 'codice stanza o password errati');
    }
    const name = cleanName(msg.name);
    const sameName = room.players.find((p) => p.name.toLocaleLowerCase('it') === name.toLocaleLowerCase('it'));

    if (room.status !== STATUS.LOBBY) {
      // A partita iniziata si può solo riprendere un posto rimasto vuoto con lo
      // stesso nome (per chi ha perso la sessione, es. browser in incognito).
      if (!sameName || !room.game?.players.some((p) => p.id === sameName.id)) {
        fail('game_in_progress', 'la partita è già iniziata');
      }
      if (sameName.conn) fail('name_taken', 'questo giocatore è già connesso');
      sameName.token = randomBytes(24).toString('hex'); // la vecchia sessione non vale più
      return this.#attach(conn, room, sameName);
    }

    if (sameName) {
      if (sameName.conn) fail('name_taken', 'nome già usato in questa stanza');
      sameName.token = randomBytes(24).toString('hex');
      return this.#attach(conn, room, sameName);
    }
    if (room.players.length >= MAX_PLAYERS) fail('room_full', `la stanza è piena (massimo ${MAX_PLAYERS})`);
    const player = this.#addPlayer(room, name);
    this.#attach(conn, room, player);
  }

  #resume(conn, msg) {
    const code = cleanCode(msg.code);
    const token = cleanToken(msg.token);
    const room = this.rooms.get(code);
    const player = room?.players.find((p) => sameText(p.token, token));
    if (!player) fail('invalid_session', 'sessione scaduta, rientra con codice e password');
    this.#attach(conn, room, player);
  }

  /**
   * Collega uno schermo "tavolo": con codice e password della stanza, oppure con
   * il token tavolo ricevuto la prima volta (per riconnettersi da solo).
   */
  #watchRoom(conn, msg) {
    if (conn.session) fail('already_in_room', 'questa connessione è già in una stanza');
    const code = cleanCode(msg.code);
    const room = this.rooms.get(code);
    if (typeof msg.token === 'string') {
      const token = cleanToken(msg.token);
      if (!room || !sameText(room.tableToken, token)) fail('invalid_session', 'sessione scaduta, rientra con codice e password');
    } else {
      this.#checkRateLimit(conn);
      const password = typeof msg.password === 'string' ? msg.password : '';
      if (!room || password.length > 200 || !checkPassword(password, room.password)) {
        this.#recordFailure(conn);
        fail('wrong_credentials', 'codice stanza o password errati');
      }
    }
    if (conn.table && conn.table !== code) this.disconnect(conn);
    if (!room.tables.has(conn) && room.tables.size >= MAX_TABLES_PER_ROOM) {
      fail('too_many_tables', 'troppi schermi tavolo collegati a questa stanza');
    }
    room.tables.add(conn);
    conn.table = code;
    this.#send(conn, { type: 'watching', code, token: room.tableToken });
    this.#send(conn, this.tableViewFor(room));
  }

  /** Sceglie il proprio simbolo (uno diverso per ogni giocatore). */
  #setEmblem(room, player, msg) {
    const emblem = cleanEmblem(msg.emblem);
    if (room.players.some((p) => p.id !== player.id && p.emblem === emblem)) fail('emblem_taken', 'simbolo già scelto da un altro giocatore');
    player.emblem = emblem;
    this.#broadcast(room);
  }

  #addPlayer(room, name) {
    let id;
    do id = randomString(ID_CHARS, 8);
    while (room.players.some((p) => p.id === id));
    const emblem = EMBLEMS.find((e) => !room.players.some((p) => p.emblem === e)) ?? EMBLEMS[0];
    const player = { id, name, emblem, ready: false, ack: false, bot: false, token: randomBytes(24).toString('hex'), conn: null, offlineSince: null, forceNotified: false };
    room.players.push(player);
    return player;
  }

  /** Collega la connessione al posto. Una connessione precedente dello stesso giocatore viene chiusa. */
  #attach(conn, room, player) {
    if (conn.session) this.disconnect(conn);
    const old = player.conn;
    if (old && old !== conn) {
      old.session = null;
      this.#send(old, { type: 'replaced' });
      old.close?.(4001, 'replaced');
    }
    player.conn = conn;
    player.offlineSince = null;
    player.forceNotified = false;
    conn.session = { code: room.code, playerId: player.id };
    room.lastActivity = this.now();
    this.#send(conn, { type: 'joined', code: room.code, token: player.token, playerId: player.id });
    this.#broadcast(room);
  }

  #current(conn) {
    const s = conn.session;
    const room = s && this.rooms.get(s.code);
    const player = room?.players.find((p) => p.id === s.playerId);
    if (!player || player.conn !== conn) fail('not_in_room', 'non sei in una stanza');
    return { room, player };
  }

  #requireHost(room, player) {
    if (room.hostId !== player.id) fail('not_host', "solo l'host può farlo");
  }

  #leave(room, player) {
    const conn = player.conn;
    conn.session = null;
    player.conn = null;
    player.offlineSince = this.now();
    if (room.status === STATUS.LOBBY) {
      this.#removePlayer(room, player);
    }
    // A partita in corso il posto resta (ci si può riconnettere col token).
    this.#send(conn, { type: 'left' });
    this.#broadcast(room);
  }

  #kick(room, player, msg) {
    this.#requireHost(room, player);
    if (room.status !== STATUS.LOBBY) fail('game_in_progress', 'non si può espellere durante la partita');
    const targetId = cleanPlayerId(msg.playerId);
    const target = room.players.find((p) => p.id === targetId);
    if (!target) fail('invalid_target', 'giocatore non trovato');
    if (target === player) fail('invalid_target', 'non puoi espellere te stesso');
    const conn = target.conn;
    this.#removePlayer(room, target);
    if (conn) {
      conn.session = null;
      this.#send(conn, { type: 'kicked' });
    }
    this.#broadcast(room);
  }

  #removePlayer(room, player) {
    room.players = room.players.filter((p) => p !== player);
    if (room.sameParty?.includes(player.id)) room.sameParty = null;
    player.token = '';
    if (room.players.length === 0) {
      this.#closeRoom(room);
      return;
    }
    if (room.hostId === player.id) {
      room.hostId = (room.players.find((p) => p.conn) ?? room.players[0]).id;
    }
  }

  // ------------------------------------------------------------------ partita

  /** Passo 1 (sala d'attesa): ognuno ha scelto il simbolo e si dichiara pronto. */
  #setReady(room, player, msg) {
    if (room.status !== STATUS.LOBBY) fail('game_in_progress', 'la partita è già iniziata');
    if (typeof msg.ready !== 'boolean') fail('invalid_action', 'ready deve essere vero o falso');
    player.ready = msg.ready;
    this.#broadcast(room);
  }

  /** Regola della casa (solo host, solo in sala d'attesa): due giocatori nello stesso partito. */
  #setSameParty(room, player, msg) {
    this.#requireHost(room, player);
    if (room.status !== STATUS.LOBBY) fail('game_in_progress', 'la partita è già iniziata');
    const ids = msg.playerIds;
    if (ids == null || (Array.isArray(ids) && ids.length === 0)) {
      room.sameParty = null;
    } else {
      const valid =
        Array.isArray(ids) && ids.length === 2 && ids[0] !== ids[1] && ids.every((id) => room.players.some((p) => p.id === id));
      if (!valid) fail('invalid_target', 'scegli due giocatori diversi della stanza');
      room.sameParty = [...ids];
    }
    this.#broadcast(room);
  }

  /** Passo 2: l'host distribuisce ruoli e partiti; ognuno dovrà confermare di averli visti. */
  #startGame(room, player) {
    this.#requireHost(room, player);
    if (room.status !== STATUS.LOBBY) fail('game_in_progress', 'la partita è già iniziata');
    const n = room.players.length;
    if (n < MIN_PLAYERS || n > MAX_PLAYERS) {
      fail('invalid_player_count', `servono da ${MIN_PLAYERS} a ${MAX_PLAYERS} giocatori (ora ${n})`);
    }
    if (!room.players.every((p) => p.ready)) fail('not_ready', 'non tutti i giocatori sono pronti');
    const params = { playerIds: room.players.map((p) => p.id), seed: this.seed(), sameParty: room.sameParty ?? undefined };
    room.game = createGame(params);
    room.record = makeRecord(params); // serve al replay a fine partita; non esce finché si gioca
    room.status = STATUS.SETUP;
    room.gameNumber += 1;
    for (const p of room.players) p.ack = p.bot;
    this.#broadcast(room);
  }

  #confirmRole(room, player) {
    if (room.status !== STATUS.SETUP) fail('no_setup', 'non è il momento di confermare il ruolo');
    player.ack = true;
    this.#broadcast(room);
  }

  /** Passo 3: quando tutti hanno confermato, l'host fa partire il gioco. */
  #beginGame(room, player) {
    this.#requireHost(room, player);
    if (room.status !== STATUS.SETUP) fail('no_setup', 'non è il momento di iniziare');
    if (!room.players.every((p) => p.ack)) fail('not_confirmed', 'non tutti hanno confermato il ruolo');
    room.status = STATUS.PLAYING;
    this.#broadcast(room);
  }

  #returnToLobby(room, player) {
    this.#requireHost(room, player);
    if (room.status === STATUS.PLAYING) {
      // Via d'uscita se la partita è bloccata: serve almeno un giocatore assente da un po'.
      if (!room.players.some((p) => this.#forceable(p))) fail('game_in_progress', 'la partita è in corso');
    } else if (room.status !== STATUS.FINISHED && room.status !== STATUS.SETUP) {
      fail('game_in_progress', 'la partita è in corso');
    }
    room.status = STATUS.LOBBY;
    room.game = null;
    room.record = null;
    for (const p of room.players) {
      p.ready = p.bot;
      p.ack = false;
    }
    this.#broadcast(room);
  }

  #action(room, player, msg) {
    if (room.status !== STATUS.PLAYING || !room.game) fail('no_game', 'nessuna partita in corso');
    if (!room.game.players.some((p) => p.id === player.id)) fail('not_playing', 'non partecipi a questa partita');
    const action = cleanAction(msg.action, player.id);
    this.#apply(room, action);
  }

  /**
   * Sblocco dell'host: al posto di un giocatore offline da almeno FORCE_AFTER_MS
   * il server gioca una mossa neutra e legale, senza che nessuno veda nulla in più:
   * voto Nein, carte scartate/promulgate a caso (il Cancelliere non propone mai il
   * veto, il Presidente lo rifiuta), candidato o bersaglio a caso. L'esecuzione non
   * si decide a caso: in quel caso l'host aspetta o torna alla sala d'attesa.
   */
  #forceMove(room, player, msg) {
    this.#requireHost(room, player);
    const target = room.players.find((p) => p.id === cleanPlayerId(msg.playerId));
    if (!target) fail('invalid_target', 'giocatore non trovato');
    if (!this.#forceable(target)) fail('not_absent', 'il giocatore non è offline da abbastanza tempo');
    if (room.status === STATUS.SETUP) {
      target.ack = true;
      this.#notify(room, { code: 'forced', playerId: target.id });
      return this.#broadcast(room);
    }
    if (room.status !== STATUS.PLAYING || !room.game) fail('no_game', 'nessuna partita in corso');
    const game = room.game;
    const acts = availableActions(game, target.id).filter((a) => !(a.type === ACTION.VOTE && a.hasVoted));
    const act = acts.find((a) => a.type !== ACTION.PROPOSE_VETO);
    if (!act) fail('not_waiting', 'ora non si aspetta una mossa da questo giocatore');
    const pick = (list) => list[randomInt(list.length)];
    const action = { type: act.type, playerId: target.id };
    switch (act.type) {
      case ACTION.VOTE:
        action.vote = false;
        break;
      case ACTION.NOMINATE:
      case ACTION.INVESTIGATE:
      case ACTION.SPECIAL_ELECTION:
        action.targetId = pick(act.targets);
        break;
      case ACTION.PRESIDENT_DISCARD:
      case ACTION.CHANCELLOR_ENACT:
        action.cardIndex = pick(act.cardIndexes);
        break;
      case ACTION.VETO_RESPONSE:
        action.accept = false;
        break;
      case ACTION.POLICY_PEEK:
        break;
      default:
        fail('cannot_force', 'questa mossa non si può decidere a caso: aspetta o torna alla sala d’attesa');
    }
    this.#apply(room, action, { notice: { code: 'forced', playerId: target.id } });
  }

  #apply(room, action, { notice } = {}) {
    const wasOver = room.game.phase === PHASE.GAME_OVER;
    room.game = applyAction(room.game, action); // lancia RuleError se non valida
    room.record?.actions.push(action);
    if (room.game.phase === PHASE.GAME_OVER) {
      room.status = STATUS.FINISHED;
      // Le partite di prova (posti finti) non entrano in classifica.
      if (!wasOver && !room.debug && !room.players.some((p) => p.bot)) {
        this.stats.add(buildRecord(room.game, room.players, { at: this.now(), roomCode: room.code }));
      }
    }
    if (notice) this.#notify(room, notice);
    this.#broadcast(room);
  }

  /**
   * Replay: i fotogrammi contengono ruoli e carte, quindi si inviano solo a partita
   * finita (e solo a chi è in stanza o guarda il tavolo). Prima: errore.
   */
  #sendReplay(conn, room) {
    if (!room || room.status !== STATUS.FINISHED || room.game?.phase !== PHASE.GAME_OVER || !room.record) {
      fail('replay_unavailable', 'il replay è disponibile solo a partita finita');
    }
    this.#send(conn, { type: 'replay', gameNumber: room.gameNumber, ...buildReplay(room.record) });
  }

  // ------------------------------------------------- modalità di prova (debug)
  // Attiva solo con DEBUG_MODE=1 sul server e solo nelle stanze create con
  // debug: true. L'host può aggiungere posti senza telefono e agire per chiunque,
  // e riceve le viste di tutti i giocatori (che quindi non sono più segrete).

  #requireDebugHost(room, player) {
    if (!room.debug) fail('debug_disabled', 'modalità di prova non attiva');
    this.#requireHost(room, player);
  }

  #debugAddPlayers(room, player, msg) {
    this.#requireDebugHost(room, player);
    if (room.status !== STATUS.LOBBY) fail('game_in_progress', 'la partita è già iniziata');
    const count = Number.isInteger(msg.count) ? Math.min(Math.max(msg.count, 1), MAX_PLAYERS) : 1;
    let n = 1;
    for (let i = 0; i < count && room.players.length < MAX_PLAYERS; i++) {
      while (room.players.some((p) => p.name === `Prova ${n}`)) n++;
      const bot = this.#addPlayer(room, `Prova ${n}`);
      bot.bot = true;
      bot.ready = true;
    }
    this.#broadcast(room);
  }

  #debugAs(room, player, msg) {
    this.#requireDebugHost(room, player);
    if (room.status !== STATUS.PLAYING || !room.game) fail('no_game', 'nessuna partita in corso');
    const targetId = cleanPlayerId(msg.playerId);
    if (!room.game.players.some((p) => p.id === targetId)) fail('invalid_target', 'giocatore non trovato');
    this.#apply(room, cleanAction(msg.action, targetId));
  }

  debugViewFor(room) {
    return {
      type: 'debugState',
      views: Object.fromEntries(room.players.map((p) => [p.id, this.viewFor(room, p)])),
    };
  }

  #closeRoom(room) {
    this.rooms.delete(room.code);
    this.#changed();
    for (const t of room.tables) {
      t.table = null;
      this.#send(t, { type: 'roomClosed' });
    }
    room.tables.clear();
  }

  // ------------------------------------------------------------------- invio

  #publicRoom(room) {
    return {
      code: room.code,
      debug: room.debug,
      status: room.status,
      hostId: room.hostId,
      gameNumber: room.gameNumber,
      hasReplay: room.status === STATUS.FINISHED && Boolean(room.record),
      minPlayers: MIN_PLAYERS,
      maxPlayers: MAX_PLAYERS,
      players: room.players.map((p) => ({
        id: p.id,
        name: p.name,
        emblem: p.emblem,
        ready: p.ready,
        ack: p.ack,
        connected: Boolean(p.conn),
        canForce: this.#forceable(p),
        isHost: p.id === room.hostId,
      })),
    };
  }

  /** Ciò che vede uno schermo tavolo: dati pubblici della stanza + getPublicView. */
  tableViewFor(room) {
    return { type: 'table', room: this.#publicRoom(room), game: room.game && room.status !== STATUS.SETUP ? getPublicView(room.game) : null };
  }

  /** Ciò che un giocatore vede della stanza: dati pubblici + la sua vista di gioco. */
  viewFor(room, player) {
    return {
      type: 'state',
      room: this.#publicRoom(room),
      you: { id: player.id, name: player.name, isHost: player.id === room.hostId },
      // la regola della casa è nota solo all'host
      sameParty: player.id === room.hostId ? room.sameParty : null,
      game: room.game && room.game.players.some((p) => p.id === player.id) ? getPlayerView(room.game, player.id) : null,
    };
  }

  #broadcast(room) {
    if (!this.rooms.has(room.code)) return;
    this.#changed();
    for (const p of room.players) if (p.conn) this.#send(p.conn, this.viewFor(room, p));
    const host = room.players.find((p) => p.id === room.hostId);
    if (room.debug && host?.conn) this.#send(host.conn, this.debugViewFor(room));
    if (room.tables.size) {
      const view = this.tableViewFor(room);
      for (const t of room.tables) this.#send(t, view);
    }
  }

  #send(conn, obj) {
    try {
      conn.send(obj);
    } catch (err) {
      console.error('invio fallito', err);
    }
  }

  // ------------------------------------------------------- limite tentativi

  #checkRateLimit(conn) {
    const now = this.now();
    const recent = (this.failures.get(conn.ip ?? '') ?? []).filter((t) => now - t < FAIL_WINDOW_MS);
    if (recent.length >= FAIL_LIMIT) fail('too_many_attempts', 'troppi tentativi, riprova tra qualche minuto');
  }

  #recordFailure(conn) {
    const key = conn.ip ?? '';
    const list = this.failures.get(key) ?? [];
    list.push(this.now());
    this.failures.set(key, list);
  }
}
