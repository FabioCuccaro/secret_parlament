// Configurazione da variabili d'ambiente (pensata per Docker).

function int(name, fallback, env) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n < 0) throw new Error(`${name} non valido: ${raw}`);
  return n;
}

export function loadConfig(env = process.env) {
  return {
    port: int('PORT', 8100, env),
    host: env.HOST || '0.0.0.0',
    // Se impostata, serve anche questa password per CREARE una stanza (non per entrarci).
    createPassword: env.CREATE_ROOM_PASSWORD || '',
    // Dietro Cloudflare Tunnel: usa CF-Connecting-IP / X-Forwarded-For per il limite di tentativi.
    trustProxy: env.TRUST_PROXY === '1' || env.TRUST_PROXY === 'true',
    // Origini ammesse per il WebSocket, separate da virgola (vuoto = qualsiasi).
    allowedOrigins: (env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    // Modalità di prova: una persona controlla tutti i posti (pagina /debug.html). Mai in produzione.
    debug: env.DEBUG_MODE === '1' || env.DEBUG_MODE === 'true',
    maxRooms: int('MAX_ROOMS', 50, env),
    // Una stanza senza nessuno connesso viene eliminata dopo questo tempo.
    roomIdleMs: int('ROOM_IDLE_MINUTES', 12 * 60, env) * 60_000,
    // Cartella dove salvare le partite (rooms.json). Vuota = nessun salvataggio.
    dataDir: env.DATA_DIR || '',
    publicDir: env.PUBLIC_DIR || new URL('../../public/', import.meta.url).pathname,
  };
}
