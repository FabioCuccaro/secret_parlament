# Pubblicare Secret Parliament sul NAS

Il gioco gira in un container Docker; un secondo container (Cloudflare Tunnel) lo rende
raggiungibile da fuori casa senza aprire porte sul router.

## 1. Immagine
Ad ogni modifica su `main` GitHub costruisce l'immagine `ghcr.io/fabiocuccaro/secret_parlament:latest`
(workflow "Immagine Docker"). La prima volta: GitHub → profilo → Packages → `secret_parlament` →
Package settings → rendi il pacchetto **pubblico** (nell'immagine non ci sono segreti; la password sta solo nel `.env`)
così il NAS può scaricarla senza login.

## 2. Sul NAS (app Docker UGOS → Project)
1. Crea la cartella `docker/parliament` e mettici `deploy/docker-compose.yml` e un `.env` copiato da `deploy/env.example`.
2. Importa il progetto. Per provare in rete locale basta `docker compose up -d` equivalente (nessun profilo): http://192.168.1.65:8101
3. Aggiornare: ricrea il progetto/scarica di nuovo l'immagine.

## 3. Da fuori casa
**A. Con dominio (definitivo)**: dominio su Cloudflare → Zero Trust → Networks → Tunnels → crea tunnel,
copia il token in `TUNNEL_TOKEN`, aggiungi un Public hostname `gioco.tuodominio.it` → servizio `http://parliament:8100`.
Imposta `ALLOWED_ORIGINS=https://gioco.tuodominio.it` e avvia con il profilo `dominio`.

**B. Provvisorio, senza account**: avvia con il profilo `rapido`; l'indirizzo `https://xxxx.trycloudflare.com`
compare nei log di `parliament-tunnel-rapido` e cambia a ogni riavvio.
Col profilo `rapido` parte anche `parliament-notifica`: controlla il tunnel ogni 15 secondi e, ogni volta che l'indirizzo cambia (avvio, aggiornamento, ricreazione), scrive quello nuovo
in un canale Discord. Crea il webhook (Impostazioni canale → Integrazioni → Webhook) e metti l'indirizzo in `DISCORD_WEBHOOK_URL`.

Il server si fida di Cloudflare per l'IP reale (`TRUST_PROXY=1`); la modalità debug resta spenta.
