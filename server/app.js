import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import { validateContact } from '../public/assets/js/validation.js';
import { adminHeaders, createAdminRouter } from './admin.js';
import { createAnalytics, normalizePath, retentionDays } from './analytics.js';
import { adminDisabledReason, createAuth } from './auth.js';
import { createContactStore } from './contacts.js';
import { openDatabase } from './db.js';
import { escapeHtml } from './mailer.js';
import { createMetrics } from './metrics.js';
import { createNotifier } from './notifier.js';
import { clientIp, createRateLimiter } from './rate-limit.js';
import { applyTrustProxy } from './trust-proxy.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');
const BODY_LIMIT = '16kb';
const EVENT_LIMIT = '4kb';

const log = {
  info: (event, meta = {}) => console.info(`[contact] ${event}`, meta),
  error: (event, meta = {}) => console.error(`[contact] ${event}`, meta),
};

/** Página mínima para el envío sin JavaScript (POST de formulario clásico). */
function htmlPage(title, body) {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} · Orby Technologic</title><link rel="stylesheet" href="/assets/css/styles.css"></head>
<body class="plain-page"><main id="contenido" class="container plain"><h1>${escapeHtml(title)}</h1>${body}
<p><a class="btn btn--secondary" href="/#contacto">Volver al sitio</a></p></main></body></html>`;
}

function wantsHtml(req) {
  return Boolean(req.is('application/x-www-form-urlencoded')) && req.accepts(['html', 'json']) === 'html';
}

/**
 * Crea la app Express.
 * @param {object} opts
 * @param {{ sendMail: Function }} opts.transport  transporte nodemailer (o un doble en pruebas)
 * @param {object} [opts.env]                    variables de entorno
 * @param {import('node:sqlite').DatabaseSync|null} [opts.db]  base de datos abierta; sin indicarla se usa una
 *   en memoria (pruebas) y con `null` la web funciona en modo degradado: el formulario solo envía correo
 * @param {object} [opts.rateLimit]              { windowMs, max } del formulario
 */
export function createApp({ transport, env = process.env, db = openDatabase(':memory:'), rateLimit = {} } = {}) {
  const contacts = db && createContactStore(db);
  const notifier = createNotifier({ transport, db, contacts, env, log });
  const retention = retentionDays(env);
  const paths = readdirSync(PUBLIC_DIR).filter((f) => f.endsWith('.html')).map((f) => normalizePath(`/${f}`));
  const analytics = db && createAnalytics({ db, paths, retention });

  const app = express();
  app.disable('x-powered-by');
  app.locals.notifier = notifier;
  app.locals.analytics = analytics;
  applyTrustProxy(app, env.TRUST_PROXY);

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          fontSrc: ["'self'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
          baseUri: ["'self'"],
          objectSrc: ["'none'"],
        },
      },
      crossOriginEmbedderPolicy: false,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    }),
  );
  app.use((req, res, next) => {
    res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  const limiter = createRateLimiter({
    onLimited: (req, res) =>
      wantsHtml(req)
        ? res.status(429).send(htmlPage('Demasiados envíos', '<p>Recibimos varias consultas seguidas. Inténtalo de nuevo en unos minutos.</p>'))
        : res.status(429).json({ ok: false, error: 'rate_limited' }),
    ...rateLimit,
  });

  app.post(
    '/api/contact',
    limiter,
    express.json({ limit: BODY_LIMIT, strict: true }),
    express.urlencoded({ limit: BODY_LIMIT, extended: false, parameterLimit: 20 }),
    async (req, res) => {
      const html = wantsHtml(req);
      if (!req.is('application/json') && !req.is('application/x-www-form-urlencoded')) {
        return res.status(415).json({ ok: false, error: 'unsupported_media_type' });
      }
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};

      // Honeypot: responder como éxito sin enviar, para no revelar la detección.
      if (typeof body.website !== 'undefined' && String(body.website).trim() !== '') {
        log.info('honeypot');
        return html
          ? res.status(200).send(htmlPage('¡Gracias! Recibimos tu consulta', '<p>Te escribiremos para coordinar el siguiente paso.</p>'))
          : res.status(200).json({ ok: true });
      }

      const result = validateContact(body);
      if (!result.ok) {
        log.info('invalid', { fields: Object.keys(result.errors) });
        if (html) {
          const items = Object.values(result.errors).map((m) => `<li>${escapeHtml(m)}</li>`).join('');
          return res.status(400).send(htmlPage('Revisa tu consulta', `<ul>${items}</ul>`));
        }
        return res.status(400).json({ ok: false, error: 'validation', errors: result.errors });
      }

      // Primero se guarda; el correo sale en segundo plano y no hace esperar al visitante.
      const receivedAt = new Date();
      let id = null;
      try {
        if (contacts) id = contacts.save(result.data, receivedAt.getTime());
      } catch (err) {
        log.error('save_failed', { code: err?.code, errcode: err?.errcode });
      }
      if (id !== null) {
        log.info('saved', { id, tipo: result.data.tipo });
        notifier.notify(id, result.data, receivedAt);
      } else {
        // Sin base de datos, el correo es la única copia: hay que confirmar que sale.
        try {
          await notifier.send(result.data, receivedAt);
          log.info('sent_without_db', { tipo: result.data.tipo });
        } catch (err) {
          // Sin datos personales: solo códigos técnicos.
          log.error('send_failed', { code: err?.code, responseCode: err?.responseCode });
          return html
            ? res.status(502).send(htmlPage('No pudimos enviar tu consulta', '<p>Puede ser un problema de conexión o del servicio. Inténtalo de nuevo en unos minutos.</p>'))
            : res.status(502).json({ ok: false, error: 'send_failed' });
        }
      }
      return html
        ? res.status(200).send(htmlPage('¡Gracias! Recibimos tu consulta', '<p>Te escribiremos al correo que indicaste para coordinar el siguiente paso.</p>'))
        : res.status(200).json({ ok: true });
    },
  );

  // Estadística propia. Se lee como texto porque sendBeacon no permite elegir siempre el Content-Type.
  app.post(
    '/api/evento',
    createRateLimiter({ windowMs: 60_000, max: 240 }),
    express.text({ limit: EVENT_LIMIT, type: ['application/json', 'text/plain'] }),
    (req, res) => {
      let payload = null;
      try { payload = JSON.parse(req.body); } catch { /* se responde 400 abajo */ }
      if (payload === null) return res.status(400).json({ ok: false, error: 'bad_request' });
      const crossSite = req.get('sec-fetch-site') === 'cross-site';
      if (analytics && !crossSite) {
        try {
          const ok = analytics.record(payload, { ip: clientIp(req), ua: req.get('user-agent'), host: req.hostname });
          if (!ok) return res.status(400).json({ ok: false, error: 'bad_request' });
        } catch (err) {
          log.error('analytics_failed', { code: err?.code, errcode: err?.errcode });
        }
      }
      return res.status(204).end();
    },
  );

  // Healthcheck para Docker / proxy: sin estado, sin dependencias externas.
  app.get('/healthz', (req, res) => res.set('Cache-Control', 'no-store').json({ ok: true }));

  app.all(['/api/contact', '/api/evento'], (req, res) => res.status(405).set('Allow', 'POST').json({ ok: false, error: 'method_not_allowed' }));
  app.use('/api', (req, res) => res.status(404).json({ ok: false, error: 'not_found' }));

  // Panel privado. Sin credenciales válidas no se monta: /admin responde el mismo 404 que cualquier otra ruta.
  const disabled = adminDisabledReason(env);
  if (disabled) {
    app.locals.adminDisabled = disabled;
  } else if (!db) {
    app.use('/admin', adminHeaders, (req, res) =>
      res.status(503).send(htmlPage('Panel no disponible', '<p>No se pudo abrir la base de datos. Revisa los registros del servidor.</p>')));
  } else {
    const auth = createAuth({ db, env });
    app.locals.auth = auth;
    app.use('/admin', adminHeaders, createAdminRouter({ auth, contacts, notifier, dashboard: createMetrics(db), retention }));
  }

  // Solo se sirve public/: .env, data/, admin/, server/, package.json y node_modules quedan fuera.
  app.use(express.static(PUBLIC_DIR, { dotfiles: 'ignore', index: 'index.html', extensions: ['html'], maxAge: '1h' }));

  app.use((req, res) => {
    res.status(404);
    if (req.accepts('html')) {
      return res.send(htmlPage('Página no encontrada', '<p>La página que buscas no existe.</p>'));
    }
    return res.json({ ok: false, error: 'not_found' });
  });

  // Errores de parseo del body (JSON inválido, tamaño excedido, etc.).
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err?.type === 'entity.too.large') {
      return wantsHtml(req)
        ? res.status(413).send(htmlPage('Consulta demasiado larga', '<p>Acorta el mensaje e inténtalo de nuevo.</p>'))
        : res.status(413).json({ ok: false, error: 'payload_too_large' });
    }
    if (err?.code === 'EBUSY') return res.status(503).json({ ok: false, error: 'busy' });
    if (err?.type === 'entity.parse.failed' || err?.status === 400) return res.status(400).json({ ok: false, error: 'bad_request' });
    log.error('unhandled', { code: err?.code, type: err?.type });
    return res.status(500).json({ ok: false, error: 'server_error' });
  });

  return app;
}
