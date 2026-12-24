import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';

const ENV = { SMTP_USER: 'bot@orby.test', CONTACT_TO: 'inbox@orby.test', MAIL_FROM_NAME: 'Orby Technologic' };

const valid = () => ({
  nombre: 'Ana Pérez',
  email: 'ana@empresa.com',
  empresa: '',
  tipo: 'integraciones',
  presupuesto: '',
  plazo: 'urgente',
  mensaje: 'Queremos conectar la tienda en línea con el inventario.',
  consentimiento: true,
  website: '',
});

// Transporte falso: registra los mensajes, nunca envía correo real.
const transport = { sent: [], fail: false, async sendMail(msg) { if (this.fail) throw Object.assign(new Error('smtp down'), { code: 'ECONNECTION' }); this.sent.push(msg); return { messageId: 'x' }; } };

let server;
let base;
const silence = { info: console.info, error: console.error };

before(async () => {
  console.info = () => {};
  console.error = () => {};
  const app = createApp({ transport, env: ENV, rateLimit: { windowMs: 60_000, max: 1000 } });
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  console.info = silence.info;
  console.error = silence.error;
  server.close();
});
beforeEach(() => {
  transport.sent = [];
  transport.fail = false;
});

const post = (body, headers = { 'content-type': 'application/json' }) =>
  fetch(`${base}/api/contact`, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });

test('POST válido → 200 {ok:true} y envía un correo con replyTo del visitante', async () => {
  const res = await post(valid());
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(transport.sent.length, 1);
  assert.equal(transport.sent[0].replyTo.address, 'ana@empresa.com');
  assert.equal(transport.sent[0].to, 'inbox@orby.test');
});

test('POST inválido → 400 con errores por campo y sin envío', async () => {
  const res = await post({ ...valid(), email: 'no-es-correo', mensaje: 'corto' });
  assert.equal(res.status, 400);
  const json = await res.json();
  assert.equal(json.ok, false);
  assert.equal(json.error, 'validation');
  assert.ok(json.errors.email && json.errors.mensaje);
  assert.equal(transport.sent.length, 0);
});

test('intento de inyección de cabeceras → 400', async () => {
  const res = await post({ ...valid(), nombre: 'Ana\r\nBcc: victima@x.com' });
  assert.equal(res.status, 400);
  assert.equal(transport.sent.length, 0);
});

test('honeypot lleno → 200 sin enviar', async () => {
  const res = await post({ ...valid(), website: 'http://spam.example' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(transport.sent.length, 0);
});

test('fallo del transporte → la consulta queda guardada y el visitante ve éxito', async () => {
  transport.fail = true;
  const res = await post(valid());
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
});

test('body > 16kb → 413', async () => {
  const res = await post({ ...valid(), mensaje: 'x'.repeat(20_000) });
  assert.equal(res.status, 413);
  assert.equal((await res.json()).ok, false);
});

test('JSON malformado → 400', async () => {
  const res = await post('{"nombre":');
  assert.equal(res.status, 400);
  assert.equal((await res.json()).ok, false);
});

test('tipo de contenido no soportado → 415', async () => {
  const res = await post('hola', { 'content-type': 'text/plain' });
  assert.equal(res.status, 415);
});

test('envío clásico sin JS (urlencoded) → página HTML de confirmación', async () => {
  const form = new URLSearchParams({ ...valid(), consentimiento: 'on' });
  const res = await post(form.toString(), { 'content-type': 'application/x-www-form-urlencoded', accept: 'text/html' });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.equal(transport.sent.length, 1);
});

test('rate-limit por IP → 429', async () => {
  const app = createApp({ transport, env: ENV, rateLimit: { windowMs: 60_000, max: 2 } });
  const srv = app.listen(0);
  await new Promise((r) => srv.once('listening', r));
  const url = `http://127.0.0.1:${srv.address().port}/api/contact`;
  const opts = { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(valid()) };
  try {
    assert.equal((await fetch(url, opts)).status, 200);
    assert.equal((await fetch(url, opts)).status, 200);
    const res = await fetch(url, opts);
    assert.equal(res.status, 429);
    assert.deepEqual(await res.json(), { ok: false, error: 'rate_limited' });
  } finally {
    srv.close();
  }
});

test('estáticos: / sirve la landing con cabeceras de seguridad', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  const csp = res.headers.get('content-security-policy');
  assert.match(csp, /default-src 'self'/);
  assert.doesNotMatch(csp, /fonts\.googleapis\.com/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('x-powered-by'), null);
});

test('no se exponen .env, server/, package.json ni node_modules', async () => {
  for (const p of ['/.env', '/server/app.js', '/server/index.js', '/package.json', '/node_modules/express/package.json', '/data/orby.db', '/admin/panel.html', '/.env.example', '/%2e%2e/.env', '/assets/../../.env']) {
    const res = await fetch(`${base}${p}`);
    assert.equal(res.status, 404, p);
  }
});

test('GET /api/contact → 405', async () => {
  const res = await fetch(`${base}/api/contact`);
  assert.equal(res.status, 405);
});
