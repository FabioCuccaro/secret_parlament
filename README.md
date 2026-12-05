# Secret Parlament

Web app privata per giocare tra amici a un gioco ispirato a **Secret Hitler**, solo per uso personale e non commerciale.
In italiano, pensata per il telefono; la discussione avviene su Discord.

> Basato su *Secret Hitler* di Mike Boxleiter, Tommy Maranges e Max Temkin (illustrazioni di Mac Schubert),
> [secrethitler.com](https://www.secrethitler.com), licenza [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.it).
> Questo progetto usa la stessa licenza (vedi [LICENSE](LICENSE)) e non è affiliato agli autori.

## Stato

1. **Motore delle regole + test** ← questa parte
2. Server Node.js con WebSocket (codice stanza + password, ognuno riceve solo ciò che può vedere)
3. Interfaccia mobile in italiano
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

## Test

```sh
npm test
```

Usa il test runner integrato di Node (`node:test`): test mirati per ogni regola, più 500 partite casuali complete che verificano invarianti (17 carte, viste senza segreti, ogni partita termina, tutte le condizioni di vittoria raggiungibili).
