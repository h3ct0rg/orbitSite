// Panel privado /admin: páginas, recursos propios y API. Vive fuera de public/ y no se enlaza desde el sitio.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { clearSessionCookie, readToken, requireSameOrigin, setSessionCookie, validatePasswordChange } from './auth.js';
import { ESTADOS } from './contacts.js';
import { parseRange } from './metrics.js';
import { mailErrorCode, parseRecipients } from './notifier.js';
import { clientIp, createFailureLimiter, createRateLimiter } from './rate-limit.js';
import { dayOf, dayToIso } from './time.js';

const ADMIN_DIR = fileURLToPath(new URL('../admin', import.meta.url));
const CHART_DIR = path.dirname(fileURLToPath(import.meta.resolve('chart.js')));
const LOGIN_ASSETS = new Set(['admin.css', 'login.js', 'password-toggle.js']); // lo único visible sin haber entrado
const PANEL_ASSETS = new Set(['panel.js', 'api.js', 'dom.js', 'labels.js', 'dashboard.js', 'charts.js', 'consultas.js', 'ajustes.js']);

const noStoreFile = { cacheControl: false, etag: false, lastModified: false };
const fail = (res, status, error, extra = {}) => res.status(status).json({ ok: false, error, ...extra });

/** Cabeceras de todo /admin: ni buscadores ni cachés. */
export function adminHeaders(req, res, next) {
  res.set({ 'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  next();
}

export function createAdminRouter({ auth, contacts, notifier, dashboard, retention, now = () => Date.now() }) {
  const router = express.Router();
  const loginFailures = createFailureLimiter();
  const passwordFailures = createFailureLimiter();
  const mailLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 10 });

  const guard = async (req, res, next) => ((await auth.isValid(readToken(req))) ? next() : fail(res, 401, 'unauthorized'));

  /* ---------- Páginas y recursos ---------- */
  router.get('/', async (req, res) => {
    const page = (await auth.isValid(readToken(req))) ? 'panel.html' : 'login.html';
    res.sendFile(page, { root: ADMIN_DIR, ...noStoreFile });
  });
  router.get('/assets/:file', async (req, res, next) => {
    const { file } = req.params;
    if (LOGIN_ASSETS.has(file)) return res.sendFile(file, { root: ADMIN_DIR, ...noStoreFile });
    if (file !== 'chart.js' && !PANEL_ASSETS.has(file)) return next();
    if (!(await auth.isValid(readToken(req)))) return fail(res, 401, 'unauthorized');
    return file === 'chart.js'
      ? res.sendFile('chart.umd.min.js', { root: CHART_DIR, ...noStoreFile })
      : res.sendFile(file, { root: ADMIN_DIR, ...noStoreFile });
  });

  /* ---------- API ---------- */
  const api = express.Router();
  router.use('/api', api);
  api.use(requireSameOrigin, express.json({ limit: '8kb' }));

  api.post('/login', async (req, res) => {
    const attempt = loginFailures.reserve(clientIp(req));
    if (!attempt.ok) return fail(res.set('Retry-After', attempt.retryAfter), 429, 'rate_limited');
    const { usuario, clave } = req.body ?? {};
    const token = typeof usuario === 'string' && typeof clave === 'string' && clave.length <= 1000 ? await auth.login(usuario, clave) : null;
    if (!token) return fail(res, 401, 'invalid_credentials');
    attempt.refund();
    setSessionCookie(req, res, token);
    return res.json({ ok: true });
  });

  api.use(guard);

  api.post('/logout', (req, res) => {
    auth.logout(readToken(req));
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  api.get('/estado', (req, res) => {
    res.json({ ok: true, usuario: auth.user, claveInicial: auth.usesInitialPassword(), retencionDias: retention, ...contacts.counters() });
  });

  api.post('/clave', async (req, res) => {
    const errors = validatePasswordChange(req.body ?? {});
    if (Object.keys(errors).length) return fail(res, 400, 'validation', { errors });
    const attempt = passwordFailures.reserve(clientIp(req));
    if (!attempt.ok) return fail(res.set('Retry-After', attempt.retryAfter), 429, 'rate_limited');
    const token = await auth.changePassword(req.body.actual, req.body.nueva);
    if (!token) return fail(res, 400, 'validation', { errors: { actual: 'La contraseña actual no es correcta.' } });
    attempt.refund();
    setSessionCookie(req, res, token);
    return res.json({ ok: true });
  });

  api.get('/metricas', (req, res) => {
    const range = parseRange(req.query, now());
    if (!range) return fail(res, 400, 'invalid_range');
    return res.json({ ok: true, ...dashboard(range, now()) });
  });

  /* Consultas */
  const filters = (req) => ({ estado: req.query.estado, q: req.query.q, fallidos: req.query.correo === 'fallido' });
  api.get('/consultas', (req, res) => {
    const pagina = Number.parseInt(req.query.pagina, 10) || 1;
    res.json({ ok: true, ...contacts.list({ ...filters(req), pagina }) });
  });
  api.get('/consultas.csv', (req, res) => {
    res.attachment(`consultas-${dayToIso(dayOf(now()))}.csv`).type('text/csv; charset=utf-8').send(contacts.exportCsv(filters(req)));
  });

  api.param('id', (req, res, next, id) => {
    req.contact = /^\d{1,15}$/.test(id) ? contacts.get(Number(id)) : null;
    return req.contact ? next() : fail(res, 404, 'not_found');
  });
  api.get('/consultas/:id', (req, res) => {
    res.json({ ok: true, consulta: { ...req.contact, enviando: notifier.isSending(req.contact.id) } });
  });
  api.patch('/consultas/:id', (req, res) => {
    const estado = req.body?.estado;
    if (!ESTADOS.includes(estado)) return fail(res, 400, 'validation');
    contacts.setEstado(req.contact.id, estado);
    return res.json({ ok: true });
  });
  api.delete('/consultas/:id', (req, res) => {
    contacts.remove(req.contact.id);
    res.json({ ok: true });
  });
  api.post('/consultas/:id/reenviar', mailLimiter, async (req, res) => {
    const c = req.contact;
    if (c.correo === 'enviado') return fail(res, 409, 'already_sent');
    if (notifier.isSending(c.id)) return fail(res, 409, 'in_progress');
    return res.json({ ok: true, ...(await notifier.notify(c.id, c, new Date(c.creada_en))) });
  });

  /* Ajustes */
  api.get('/ajustes', (req, res) => res.json({ ok: true, ...notifier.settings() }));
  api.put('/ajustes', (req, res) => {
    const result = parseRecipients(req.body?.destinatarios);
    if (!result.ok) return fail(res, 400, 'validation', { errors: { destinatarios: result.error } });
    notifier.saveRecipients(result.list);
    return res.json({ ok: true, ...notifier.settings() });
  });
  api.post('/ajustes/correo-prueba', mailLimiter, async (req, res) => {
    try {
      await notifier.sendTest();
      return res.json({ ok: true });
    } catch (err) {
      return fail(res, 502, 'send_failed', { codigo: mailErrorCode(err) });
    }
  });

  api.use((req, res) => fail(res, 404, 'not_found'));
  return router;
}
