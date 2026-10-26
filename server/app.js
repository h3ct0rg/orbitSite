import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import { validateContact } from '../public/assets/js/validation.js';
import { buildContactMail, escapeHtml } from './mailer.js';
import { createRateLimiter } from './rate-limit.js';
import { applyTrustProxy } from './trust-proxy.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');
const BODY_LIMIT = '16kb';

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
 * @param {object} [opts.rateLimit]              { windowMs, max }
 */
export function createApp({ transport, env = process.env, rateLimit = {} } = {}) {
  const app = express();
  app.disable('x-powered-by');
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

      try {
        await transport.sendMail(buildContactMail(result.data, env));
        log.info('sent', { tipo: result.data.tipo });
        if (html) {
          return res
            .status(200)
            .send(htmlPage('¡Gracias! Recibimos tu consulta', '<p>Te escribiremos al correo que indicaste para coordinar el siguiente paso.</p>'));
        }
        return res.status(200).json({ ok: true });
      } catch (err) {
        // Sin datos personales: solo códigos técnicos.
        log.error('send_failed', { code: err?.code, responseCode: err?.responseCode });
        if (html) {
          return res
            .status(502)
            .send(htmlPage('No pudimos enviar tu consulta', '<p>Puede ser un problema de conexión o del servicio. Inténtalo de nuevo en unos minutos.</p>'));
        }
        return res.status(502).json({ ok: false, error: 'send_failed' });
      }
    },
  );

  // Healthcheck para Docker / proxy: sin estado, sin dependencias externas.
  app.get('/healthz', (req, res) => res.set('Cache-Control', 'no-store').json({ ok: true }));

  app.all('/api/contact', (req, res) => res.status(405).set('Allow', 'POST').json({ ok: false, error: 'method_not_allowed' }));
  app.use('/api', (req, res) => res.status(404).json({ ok: false, error: 'not_found' }));

  // Solo se sirve public/: .env, server/, package.json y node_modules quedan fuera.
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
    if (err?.type === 'entity.parse.failed' || err?.status === 400) return res.status(400).json({ ok: false, error: 'bad_request' });
    log.error('unhandled', { code: err?.code, type: err?.type });
    return res.status(500).json({ ok: false, error: 'server_error' });
  });

  return app;
}
