// Avvio: `npm start` (porta da PORT, predefinita 8100).
import { loadConfig } from './config.js';
import { createAppServer } from './server.js';

const config = loadConfig();
const app = createAppServer(config);

app.server.listen(config.port, config.host, () => {
  if (config.debug) console.warn('ATTENZIONE: modalità di prova attiva (DEBUG_MODE). Non usarla per partite vere.');
  console.log(`Secret Parlament in ascolto su http://${config.host}:${config.port}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    console.log(`${signal}: chiusura`);
    await app.close();
    process.exit(0);
  });
}
