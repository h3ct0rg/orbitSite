import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createApp } from './app.js';
import { createTransportFromEnv } from './mailer.js';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)), quiet: true });

const REQUIRED = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS'];
const missing = REQUIRED.filter((k) => !process.env[k]);
if (missing.length) {
  console.error(`[server] Faltan variables de entorno: ${missing.join(', ')}. Revisa .env (ver .env.example).`);
  process.exit(1);
}

const transport = createTransportFromEnv(process.env);
const app = createApp({ transport, env: process.env });
const port = Number(process.env.PORT || 3000);
// 0.0.0.0 para que el contenedor sea accesible desde el port mapping de Docker.
const host = process.env.HOST || '0.0.0.0';

const server = app.listen(port, host, () => {
  console.info(`[server] Orby Technologic landing en http://${host}:${port} (trust proxy: ${JSON.stringify(app.get('trust proxy'))})`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
