# Secret Parliament – dettagli tecnici

Documento per chi sviluppa: motore delle regole, server, protocollo e interfaccia. Per installazione e uso vedi il [README](../README.md).

Web app privata per giocare tra amici a un gioco ispirato a **Secret Hitler**, solo per uso personale e non commerciale.
In italiano, pensata per il telefono; la discussione avviene su Discord.

> Basato su *Secret Hitler* di Mike Boxleiter, Tommy Maranges e Max Temkin (illustrazioni di Mac Schubert),
> [secrethitler.com](https://www.secrethitler.com), licenza [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.it).
> Questo progetto usa la stessa licenza (vedi [LICENSE](../LICENSE)) e non è affiliato agli autori.

## Stato

1. Motore delle regole + test
2. Server Node.js con WebSocket (codice stanza + password, ognuno riceve solo ciò che può vedere)
3. **Interfaccia mobile in italiano + schermo tavolo** ← questa parte
4. Docker sul NAS + Cloudflare Tunnel

## Motore delle regole (`src/engine`)

JavaScript puro (ESM), nessuna dipendenza, nessun accesso a rete o UI. Richiede Node.js 20+.

```js
import { createGame, applyAction, getPlayerView, ACTION } from './src/engine/index.js';

let state = createGame({ playerIds: ['anna', 'bruno', 'carla', 'dario', 'elena'], seed: 42 });
state = applyAction(state, { type: ACTION.NOMINATE, playerId: state.presidentId, targetId: 'carla' });
const view = getPlayerView(state, 'anna'); // da inviare solo ad anna
```

- `createGame({ playerIds, seed?, firstPresidentId? })`: ruoli e mazzo mescolati con un generatore con seme, quindi le partite sono riproducibili.
- `applyAction(state, action)`: restituisce un **nuovo** stato (quello vecchio non cambia) oppure lancia `RuleError` con un `code` stabile (es. `not_president`, `ineligible_chancellor`, `wrong_phase`) da tradurre nella UI.
- `getPlayerView(state, playerId)` / `getPublicView(state)`: l'unica cosa da inviare ai client. Contiene il proprio ruolo, i ruoli che il giocatore conosce, le carte in mano solo a chi le ha, i risultati privati (indagini, anteprima, carte pescate e passate), il registro pubblico e `availableActions` con i bersagli validi.
- Lo `state` completo contiene segreti (ruoli, mazzo, seme): resta sul server.

### Azioni

| `type` | Chi | Parametri |
|---|---|---|
| `nominate` | Presidente candidato | `targetId` |
| `vote` | ogni giocatore vivo | `vote: true/false` (modificabile finché non votano tutti) |
| `presidentDiscard` | Presidente | `cardIndex` (0–2) |
| `chancellorEnact` | Cancelliere | `cardIndex` (0–1), carta da promulgare |
| `proposeVeto` | Cancelliere (da 5 leggi fasciste) | – |
| `vetoResponse` | Presidente | `accept: true/false` |
| `investigate` / `specialElection` / `execute` | Presidente | `targetId` |
| `policyPeek` | Presidente | – |

### Regole implementate (regolamento ufficiale)

- 5–10 giocatori: ruoli 3/1+H, 4/1+H, 4/2+H, 5/2+H, 5/3+H, 6/3+H. I Fascisti conoscono compagni e Hitler; Hitler conosce i Fascisti solo con 5–6 giocatori.
- Mazzo di 17 carte (6 liberali, 11 fasciste); se restano meno di 3 carte si rimescolano gli scarti con le carte rimaste.
- Presidenza a rotazione saltando i giustiziati; limiti di mandato sull'ultimo governo **eletto** (con 5 o meno vivi solo l'ultimo Cancelliere è escluso).
- Tracciato elettorale: 3 governi falliti → caos, si promulga la carta in cima, poteri ignorati, limiti di mandato azzerati.
- Poteri: 5–6 giocatori Anteprima (3ª), Esecuzione (4ª, 5ª); 7–8 Indagine (2ª), Elezione Speciale (3ª), Esecuzione (4ª, 5ª); 9–10 Indagine (1ª, 2ª), Elezione Speciale (3ª), Esecuzione (4ª, 5ª). Nessuno può essere indagato due volte; l'indagine mostra solo il partito.
- Elezione Speciale: dopo, la rotazione riparte dalla sinistra di chi l'ha indetta.
- Veto da 5 leggi fasciste: se il Presidente accetta le carte sono scartate e il tracciato avanza di 1 (può causare il caos); se rifiuta, il Cancelliere deve promulgare.
- Vittorie: 5 leggi liberali o Hitler giustiziato (Liberali); 6 leggi fasciste o Hitler eletto Cancelliere dopo 3 leggi fasciste (Fascisti).

Non incluse: le varianti di bilanciamento non ufficiali di alcuni siti (es. una legge fascista iniziale con 6 giocatori).

## Server (`src/server`)

```sh
npm install
npm start          # http://localhost:8100
npm run dev        # come sopra, con la modalità di prova attiva
```

Un solo processo Node serve i file del client (`public/`) e il WebSocket su `/ws`, sulla stessa porta: dietro Cloudflare Tunnel basta puntare a quella porta. Lo stato è in memoria: riavviando il container le stanze si perdono.

### Variabili d'ambiente

| Variabile | Predefinito | Cosa fa |
|---|---|---|
| `PORT` | `8100` | porta HTTP/WebSocket |
| `HOST` | `0.0.0.0` | interfaccia di ascolto |
| `CREATE_ROOM_PASSWORD` | vuota | se impostata, serve anche questa per **creare** una stanza (consigliato una volta esposto su internet) |
| `TRUST_PROXY` | `0` | `1` dietro Cloudflare: usa `CF-Connecting-IP` per il limite di tentativi |
| `ALLOWED_ORIGINS` | vuota | origini ammesse per il WebSocket, es. `https://gioco.tuodominio.it` |
| `MAX_ROOMS` | `50` | stanze aperte contemporaneamente |
| `ROOM_IDLE_MINUTES` | `720` | una stanza senza nessuno connesso viene chiusa dopo questo tempo |
| `DATA_DIR` | vuoto (`/data` nel Docker) | cartella dove salvare le partite in `rooms.json` e lo storico in `stats.json`; vuoto = nessun salvataggio |
| `DEBUG_MODE` | `0` | `1` attiva la modalità di prova (vedi sotto). **Mai in produzione.** |

### Come funziona

- **Stanze**: chi crea sceglie nome e password e diventa host; riceve un codice di 4 lettere. Gli altri entrano con codice, password e nome (unico nella stanza). 5–10 giocatori; l'host può espellere nella stanza d'attesa e avvia la partita. A fine partita può tornare alla stanza o iniziarne subito un'altra.
- **Riconnessione**: entrando si riceve un token segreto del proprio posto. Il client lo salva in `sessionStorage` (riprende da solo dopo un ricaricamento o il blocco del telefono) e una copia in `localStorage`, offerta con un pulsante "Riprendi" in una scheda nuova: così due schede dello stesso browser non si rubano il posto. Chi ha perso il token può riprendersi un posto **offline** a partita in corso rientrando con codice, password e lo stesso nome (il vecchio token smette di valere). Le connessioni morte vengono chiuse con un heartbeat ogni 30 s, e gli altri vedono il giocatore offline.
- **Cosa riceve ogni client**: solo `getPlayerView` per il proprio posto più i dati pubblici della stanza (nomi, chi è connesso, host). Lo stato completo, i token e gli hash delle password non escono dal server.
- **Validazione**: ogni messaggio è JSON di massimo 4 KB; per le azioni di gioco si tengono solo i campi previsti con il tipo giusto e l'id del giocatore lo decide il server, poi il motore controlla le regole. Password delle stanze salvate con scrypt; massimo 10 tentativi falliti per IP ogni 10 minuti; stesso errore per codice inesistente e password sbagliata.

### Protocollo (JSON su `/ws`)

Client → server: `createRoom {name, password, createPassword?, debug?}`, `joinRoom {code, password, name}`, `resume {code, token}`, `leave`, `kick {playerId}`, `startGame`, `returnToLobby`, `forceMove {playerId}`, `action {action: {type, ...}}` (vedi tabella azioni), `watchRoom {code, password}` oppure `watchRoom {code, token}` (schermo tavolo), `unwatch`, `getReplay`, `ping`.

Server → client: `joined {code, token, playerId}`, `state {room, you, game}` (a ogni cambiamento), `watching {code, token}` e `table {room, game}` (schermo tavolo, `game` = `getPublicView`), `roomClosed`, `error {code, message}`, `left`, `kicked`, `replaced` (il posto è stato aperto altrove), `pong`. I codici di errore sono stabili e in inglese, la UI li tradurrà.

### Modalità di prova

Con `DEBUG_MODE=1` la pagina `/debug.html` crea una stanza di prova in cui una persona sola controlla tutti i posti: aggiunge giocatori finti ("Prova 1", …), vede le viste di tutti affiancate con i loro pulsanti, e può far fare mosse casuali automatiche agli altri. Solo l'host della stanza di prova riceve tutte le viste (`debugState`) e può agire per gli altri (`debugAs {playerId, action}`, `debugAddPlayers {count}`); amici veri possono comunque entrare dalla pagina normale. Senza `DEBUG_MODE` questi messaggi vengono rifiutati.

Nella stanza di prova l'host può anche passare all'interfaccia vera (link in `/debug.html`, stessa scheda): gioca il suo posto come dal telefono, con i pulsanti "Aggiungi giocatori di prova" e "Fai giocare gli altri" (mosse casuali dei posti finti). Per provare più telefoni veri basta aprire più schede: ognuna tiene il proprio posto.

## Interfaccia (`public/`)

Niente build: HTML, CSS e moduli JavaScript serviti così come sono.

- **`/`** – app per il telefono: ingresso (entra / crea stanza / riprendi il posto), sala d'attesa con codice da condividere, ruolo segreto "tieni premuto per vedere" (si rivede dal pulsante Ruolo), nomina, voto Ja/Nein (modificabile finché non votano tutti), Presidente che scarta, Cancelliere che promulga o propone il veto, risposta al veto, poteri presidenziali (indagine e anteprima mostrate solo a chi le usa), tabellone, giocatori con i voti dell'ultima votazione, informazioni riservate, cronologia, fine partita con tutti i ruoli. Azioni irreversibili con selezione + conferma. In ogni schermata c'è "Il turno in breve": i 4 passi (nomina, voto, leggi, potere), quello attuale e chi deve agire ora.
- **`/tavolo.html`** – schermo per PC, TV o condivisione su Discord, con due plance (liberale e fascista) come sul gioco da tavolo, pile di mazzo e scarti, targhe Presidente/Cancelliere e schede di voto che si girano a votazione finita: si collega con codice e password della stanza e riceve solo la vista pubblica (nessun ruolo, nessuna carta), con tabellone grande, giocatori, voti, "cosa succede ora" e cronologia. Massimo 4 schermi tavolo per stanza.
- Testi: tutto in italiano in `js/i18n.js`, compresi i codici di errore di server e motore (un test controlla che non ne manchi nessuno).
- **Stili**: tre temi, *Manifesto* (predefinito: carta e inchiostro con blocchi colorati, diagonali e caratteri condensati, set di carte D4 dei mockup), *Dossier* (carta e inchiostro) e *Notte* (scuro), scelti dal menu e ricordati sul dispositivo; `?tema=notte` nell'indirizzo li forza (comodo per il tavolo). Colori, font, angoli, sfondo e aspetto delle carte sono variabili in `css/themes.css`: per rifinire carte, sfondi e scritte si cambia solo quel file. Ogni colore di partito è sempre accompagnato da forma ed etichetta (cerchio con croce = Liberale, triangolo = Fascista, corona = Hitler). I font arrivano da Google Fonts, con ripiego sui font di sistema.

## Haraki e i giochi di carte

`/` è l'ingresso di Haraki (`public/index.html`), Secret Parliament è in `/parliament.html` (il tavolo resta `/tavolo.html`), Lanterne e Sincro in `/gioco.html`. Con codice e password, `POST /entra {code, password}` risponde a quale gioco appartiene la stanza (stesso limite di tentativi).

I motori stanno in `src/games/`, le loro stanze in `src/server/cardhub.js`, su WebSocket `/ws-giochi` e, con `DATA_DIR`, in `giochi.json`. Client → server: `createRoom {game, name, password, createPassword?}`, `joinRoom`, `resume`, `leave`, `kick`, `settings {sixth}`, `start`, `toLobby`, `action {action}`. Azioni di Lanterne: `clue {targetId, color | rank}`, `play {cardId}`, `discard {cardId}`; di Sincro: `ready`, `play {card}`, `sigh`, `sighCancel`. Sincro: 12, 10 o 8 livelli (2, 3, 4 giocatori), tante vite quanti i giocatori, un sospiro iniziale.

Mancano per ora, rispetto a Secret Parliament: schermo tavolo, passaggio automatico dell'host, classifica e replay.

## Test

```sh
npm test
```

Usa il test runner integrato di Node (`node:test`). Server: stanze, password, limite tentativi, riconnessione, viste filtrate, validazione delle azioni, modalità di prova, partite complete giocate tramite server e una prova end-to-end con WebSocket veri. Motore: test mirati per ogni regola, più 500 partite casuali complete che verificano invarianti (17 carte, viste senza segreti, ogni partita termina, tutte le condizioni di vittoria raggiungibili).


### Simboli dei giocatori

Ogni giocatore ha un sigillo (12 simboli originali, `public/js/emblems.js`; colori in `themes.css` come `--seal-*`). Assegnato in automatico, si cambia in sala d'attesa con il messaggio `setEmblem {emblem}` (uno diverso per giocatore). Compare in `room.players[].emblem`.

### Fasi prima della partita

1. **Sala d'attesa** (`status: lobby`): ognuno sceglie il simbolo e preme "Sono pronto" (`setReady {ready}`).
2. **Ruoli** (`status: setup`): quando tutti sono pronti l'host preme `startGame` (distribuisce ruoli e partiti). Ognuno vede il proprio e conferma con `confirmRole`. L'host può annullare con `returnToLobby`.

**Replay.** Il motore è deterministico: il server tiene per ogni partita `room.record` (giocatori, seme, regola della casa e lista delle azioni applicate, comprese le mosse forzate) e lo salva con le stanze. Il record non è mai in nessuna vista. Solo a partita finita `getReplay` (giocatori della stanza e schermi tavolo) risponde con `replay {frames, log, winner, gameNumber}`, ottenuto rigiocando il record con `buildReplay` (`src/engine/replay.js`): ogni fotogramma ha vista pubblica con ruoli svelati, carte in mano e voti. Prima della fine risponde l'errore `replay_unavailable`; `room.hasReplay` dice alla UI se mostrare il pulsante. Il record sparisce con `returnToLobby`; le stanze salvate prima di questa funzione non hanno replay.

**Giocatori assenti.** Se l'host resta offline 60 s, il ruolo passa al primo giocatore connesso (`notice host_changed`). Chi è offline da 45 s risulta `canForce` e l'host può usare `forceMove`: in fase ruoli segna il ruolo come visto, in partita il server gioca una mossa neutra e legale (voto Nein, carte a caso, nessun veto; mai un'esecuzione) e avvisa tutti con `notice forced`. Se la partita resta bloccata, con un assente da 45 s l'host può usare `returnToLobby` anche a partita in corso. Chi ha perso il telefono rientra con lo stesso nome, codice e password.
3. **Si gioca** (`status: playing`): quando tutti hanno confermato l'host manda `beginGame`. Le azioni di gioco sono rifiutate (`no_game`) prima di questo momento.

In `room.players[]` compaiono `ready` e `ack`. I giocatori di prova (debug) sono sempre pronti e confermati. Il tavolo mostra i checkpoint ma, in questa fase, non riceve la vista di gioco.

### Statistiche tra amici

- A ogni partita finita il server aggiunge un record a `DATA_DIR/stats.json` (`src/server/stats.js`): data, stanza, vincitore, motivo, turni, leggi e, per ogni posto, nome, ruolo (Hitler incluso) ed esito. Max 5000 partite.
- Nessun account: la persona è identificata dal **nome** in stanza (senza maiuscole, accenti e spazi doppi). Chi cambia nome conta come un'altra persona; chi usa il nome di un altro finisce nelle sue statistiche (il gioco è tra amici, accettato).
- Le stanze di prova (debug) o con bot non vengono registrate. Annullare una partita non la registra.
- Messaggio `getStats` (solo da chi è seduto in una stanza) → `stats` con totali, classifica e ultime 5 partite. L'app lo chiede in sala d'attesa e a fine partita.
