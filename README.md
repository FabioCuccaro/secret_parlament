# Secret Parliament (su Haraki)

La pagina iniziale è **Haraki**, una piccola piattaforma di giochi tra amici: **Secret Parliament** (descritto qui sotto) e due giochi cooperativi di carte, ancora in prova:

- **Lanterne** (2–5 giocatori): vedi le carte degli altri ma non le tue; con pochi indizi si accendono insieme le lanterne. Ogni colore ha anche una forma, così si gioca anche senza distinguere i colori.
- **Sincro** (2–4 giocatori): in silenzio, tutti insieme si giocano le carte numerate in ordine crescente.

Un gioco di deduzione sociale per 5–10 amici, ispirato a **Secret Hitler**: i Liberali cercano di approvare le loro leggi, i Fascisti (e Hitler) di infiltrarsi al governo. Si gioca dal telefono, in italiano; la discussione avviene a voce o su Discord.

Progetto privato, solo per uso personale e non commerciale.

## Com'è fatto

Sul telefono di ogni giocatore: ruolo segreto, voto e scelta delle leggi.

<p>
  <img src="docs/img/telefono-ruolo.png" alt="Il ruolo segreto sul telefono" width="30%">
  <img src="docs/img/telefono-voto.png" alt="Votazione Ja!/Nein sul telefono" width="30%">
  <img src="docs/img/telefono-leggi.png" alt="Il Presidente sceglie le leggi" width="30%">
</p>

Lo schermo tavolo (facoltativo) per PC, TV o Discord: plance, mazzo, giocatori e cronologia, senza mai mostrare ruoli o carte.

![Lo schermo tavolo durante una votazione](docs/img/tavolo.png)

## Come si gioca

1. Una persona **crea una stanza** dal telefono e condivide con gli amici il **codice** (4 lettere) e la **password**.
2. Tutti entrano dal telefono, scelgono un **simbolo** e premono "Sono pronto".
3. L'host distribuisce i ruoli: ognuno guarda il **proprio ruolo segreto** (tenendo premuto il pulsante) e conferma. Poi l'host avvia la partita.
4. Ogni turno: il Presidente nomina un Cancelliere, tutti votano **Ja!/Nein**, il governo eletto promulga una legge e a volte il Presidente usa un potere (indagine, elezione speciale, esecuzione…). Ogni schermata ha "Il turno in breve" che spiega cosa succede e chi deve agire.
5. **Schermo tavolo (facoltativo)**: una persona apre `/tavolo.html` su PC o TV, o lo condivide su Discord, con codice e password. Mostra le plance con le leggi, il mazzo, i giocatori e la cronologia, ma mai ruoli o carte in mano.

Le regole sono quelle ufficiali; il riassunto di quelle implementate è in [docs/dettagli-tecnici.md](docs/dettagli-tecnici.md).

## Installazione

Serve [Node.js](https://nodejs.org) 20 o successivo.

```sh
git clone https://github.com/FabioCuccaro/secret_parlament.git
cd secret_parlament
npm install
npm start
```

Apri poi <http://localhost:8100> (porta modificabile con la variabile `PORT`). Un solo processo serve sia le pagine sia le connessioni di gioco. Le stanze vivono in memoria: riavviando il programma si perdono.

### Provare da soli

```sh
npm run dev
```

Attiva la modalità di prova: creando una stanza con la casella "prova" puoi aggiungere giocatori finti e farli giocare a caso, senza password da scrivere. Utile per vedere un'intera partita da solo.

### Per giocare con gli amici su internet

Impostando `CREATE_ROOM_PASSWORD` solo chi la conosce può creare stanze; dietro un proxy come Cloudflare Tunnel usa anche `TRUST_PROXY=1`. L'elenco completo delle impostazioni è in [docs/dettagli-tecnici.md](docs/dettagli-tecnici.md). Il pacchetto Docker per il NAS è in preparazione.

## Personalizzare l'aspetto

Colori, font e stile delle carte sono variabili in `public/css/themes.css`; gli stili disponibili sono Manifesto (predefinito), Dossier e Notte, scelti dal menu dell'app.

## Test

```sh
npm test
```

## Licenza e attribuzioni

Basato su *Secret Hitler* di Mike Boxleiter, Tommy Maranges e Max Temkin (Goat, Wolf & Cabbage; illustrazioni di Mackenzie Schubert), [secrethitler.com](https://www.secrethitler.com). Questo progetto usa la stessa licenza, [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.it) (vedi [LICENSE](LICENSE)), e non è affiliato agli autori. Grafica e simboli sono originali. Modifiche, font (inclusi nel repo, licenza OFL) e librerie: [NOTICE.md](NOTICE.md).

## Per chi sviluppa

Motore delle regole, server, protocollo dei messaggi e struttura dell'interfaccia: [docs/dettagli-tecnici.md](docs/dettagli-tecnici.md).
