import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createApp } from './app.js';
import { createContactStore } from './contacts.js';
import { DEFAULT_DB_PATH, openDatabase } from './db.js';
import { createTransportFromEnv } from './mailer.js';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)), quiet: true });

const REQUIRED = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS'];
const missing = REQUIRED.filter((k) => !process.env[k]);
if (missing.length) {
  console.error(`[server] Faltan variables de entorno: ${missing.join(', ')}. Revisa .env (ver .env.example).`);
  process.exit(1);
}

/** Si la base de datos no abre, la landing sigue en pie y el formulario avisa solo por correo. */
function openDatabaseOrNull() {
  const file = process.env.DB_PATH || DEFAULT_DB_PATH;
  try {
    return openDatabase(file);
  } catch (err) {
    console.error(`[server] NO SE PUDO ABRIR LA BASE DE DATOS (${file}): ${err.message}. Las consultas solo se enviarán por correo y no habrá panel ni estadísticas.`);
    return null;
  }
}

const db = openDatabaseOrNull();
const transport = createTransportFromEnv(process.env);
const app = createApp({ transport, env: process.env, db });
const { analytics, notifier, adminDisabled } = app.locals;
if (adminDisabled) console.warn(`[server] Panel /admin deshabilitado: ${adminDisabled}.`);

if (db) {
  const interrupted = createContactStore(db).failInterrupted();
  if (interrupted) console.warn(`[server] ${interrupted} aviso(s) por correo quedaron a medias; se pueden reenviar desde /admin.`);
  const maintain = () => {
    try { analytics.maintain(); } catch (err) { console.error('[server] mantenimiento fallido', { code: err?.code }); }
  };
  maintain();
  setInterval(maintain, 60 * 60 * 1000).unref();
}

const port = Number(process.env.PORT || 3000);
// 0.0.0.0 para que el contenedor sea accesible desde el port mapping de Docker.
const host = process.env.HOST || '0.0.0.0';

const server = app.listen(port, host, () => {
  console.info(`[server] Orby Technologic landing en http://${host}:${port} (trust proxy: ${JSON.stringify(app.get('trust proxy'))})`);
});

// Apagado ordenado: no se aceptan peticiones nuevas, se esperan los correos en curso y se cierra la BD.
const SHUTDOWN_MS = 10_000;
let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  const deadline = Date.now() + SHUTDOWN_MS;
  const closed = new Promise((resolve) => server.close(resolve));
  const force = setTimeout(() => server.closeAllConnections(), 3000);
  await closed;
  clearTimeout(force);
  await notifier.drain(Math.max(0, deadline - Date.now()));
  db?.close();
  process.exit(0);
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, shutdown);
