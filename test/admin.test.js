import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createAuth, hashPassword, verifyPassword } from '../server/auth.js';
import { openDatabase } from '../server/db.js';
import { ENV, PASSWORD, USER, muteConsole, startApp } from './helpers.js';

let restore;
before(() => { restore = muteConsole(); });
after(() => restore());

/** Ejecuta la prueba con una app propia y la cierra siempre. */
const withApp = (options, fn) => async () => {
  const ctx = await startApp(options);
  try { await fn(ctx); } finally { await ctx.close(); }
};
const NUEVA = 'otra-clave-segura-2';
const change = (ctx, cookie, body) => ctx.request('/admin/api/clave', { method: 'POST', cookie, body });

test('sin credenciales válidas /admin responde el mismo 404 que cualquier ruta', async () => {
  for (const extra of [{ ADMIN_PASSWORD: '' }, { ADMIN_PASSWORD: 'corta-7' }, { ADMIN_USER: '' }]) {
    const ctx = await startApp({ env: { ...ENV, ...extra } });
    try {
      const accept = { accept: 'text/html' };
      const other = await ctx.request('/no-existe', { headers: accept });
      const expected = await other.text();
      for (const path of ['/admin', '/admin/', '/admin/api/estado', '/admin/assets/login.js']) {
        const res = await ctx.request(path, { headers: accept });
        assert.equal(res.status, 404, path);
        assert.equal(await res.text(), expected);
        assert.equal(res.headers.get('x-robots-tag'), null);
      }
      assert.ok(ctx.app.locals.adminDisabled);
    } finally { await ctx.close(); }
  }
});

test('8 caracteres bastan para habilitar /admin', withApp({ env: { ...ENV, ADMIN_PASSWORD: '12345678' } }, async (ctx) => {
  assert.equal((await ctx.login('12345678')).res.status, 200);
}));

test('/admin no se menciona en el sitio, robots.txt ni sitemap', () => {
  for (const file of ['index.html', 'privacidad.html', 'robots.txt', 'sitemap.xml', 'assets/js/main.js']) {
    assert.doesNotMatch(readFileSync(new URL(`../public/${file}`, import.meta.url), 'utf8'), /\/admin/, file);
  }
});

test('cabeceras noindex y no-store en todo /admin; CSP sin relajar', withApp({}, async (ctx) => {
  for (const path of ['/admin', '/admin/api/estado', '/admin/assets/admin.css', '/admin/no-existe']) {
    const res = await ctx.request(path);
    assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow', path);
    assert.equal(res.headers.get('cache-control'), 'no-store', path);
    assert.doesNotMatch(res.headers.get('content-security-policy'), /unsafe/);
  }
}));

test('sin sesión: página de login, API 401 y código del panel no accesible', withApp({}, async (ctx) => {
  assert.match(await (await ctx.request('/admin')).text(), /id="login-form"/);
  for (const [path, method] of [['/admin/api/metricas'], ['/admin/api/consultas'], ['/admin/api/consultas.csv'], ['/admin/api/consultas/1', 'DELETE'], ['/admin/api/clave', 'POST'], ['/admin/assets/panel.js'], ['/admin/assets/chart.js']]) {
    const res = await ctx.request(path, { method, body: method ? {} : undefined });
    assert.equal(res.status, 401, path);
  }
  for (const path of ['/admin/assets/..%2f..%2fserver%2fapp.js', '/admin/assets/panel.html', '/admin/assets/%2e%2e%2f.env']) {
    assert.equal((await ctx.request(path)).status, 404, path);
  }
}));

test('login: correo sin distinguir mayúsculas, cookie segura y solo el hash en la BD', withApp({}, async (ctx) => {
  const { res, cookie } = await ctx.login(PASSWORD, ` ${USER.toUpperCase()} `);
  assert.equal(res.status, 200);
  const raw = res.headers.get('set-cookie');
  assert.match(raw, /HttpOnly/);
  assert.match(raw, /SameSite=Strict/);
  assert.match(raw, /Path=\/admin/);
  assert.doesNotMatch(raw, /Secure/);
  const token = cookie.split('=')[1];
  const row = ctx.db.prepare('SELECT * FROM admin_sessions').get();
  assert.equal(row.token_hash, createHash('sha256').update(token).digest('hex'));
  assert.ok(!JSON.stringify(row).includes(token));
  assert.match(await (await ctx.request('/admin', { cookie })).text(), /panel\.js/);

  const https = await ctx.login(PASSWORD, USER, { 'x-forwarded-proto': 'https' });
  assert.match(https.res.headers.get('set-cookie'), /Secure/);
}));

test('login: mismo error con correo o clave mala; 5 fallos → 429 y el acierto no cuenta', withApp({}, async (ctx) => {
  for (let i = 0; i < 6; i += 1) assert.equal((await ctx.login()).res.status, 200);
  const a = await ctx.login('mala');
  const b = await ctx.login(PASSWORD, 'otra@ejemplo.test');
  assert.equal(a.res.status, 401);
  assert.equal(b.res.status, 401);
  assert.deepEqual(await a.res.json(), await b.res.json());
  await Promise.all([1, 2, 3].map(() => ctx.login('mala')));
  const blocked = await ctx.login();
  assert.equal(blocked.res.status, 429);
  assert.ok(Number(blocked.res.headers.get('retry-after')) > 0);
}));

test('una ráfaga en paralelo no supera el límite de intentos', withApp({}, async (ctx) => {
  const results = await Promise.all(Array.from({ length: 12 }, () => ctx.login('mala')));
  assert.equal(results.filter((r) => r.res.status === 401).length, 5);
}));

test('logout invalida la sesión en el servidor', withApp({}, async (ctx) => {
  const { cookie } = await ctx.login();
  assert.equal((await ctx.request('/admin/api/logout', { method: 'POST', cookie, body: {} })).status, 200);
  assert.equal((await ctx.request('/admin/api/estado', { cookie })).status, 401);
}));

test('la sesión caduca a las 12 horas', async () => {
  let t = 1_800_000_000_000;
  const auth = createAuth({ db: openDatabase(':memory:'), env: ENV, now: () => t });
  const token = await auth.login(USER, PASSWORD);
  t += 12 * 3_600_000 - 1000;
  assert.equal(await auth.isValid(token), true);
  t += 2000;
  assert.equal(await auth.isValid(token), false);
});

test('CSRF: exige JSON y rechaza otro origen', withApp({}, async (ctx) => {
  const { cookie } = await ctx.login();
  const put = (headers, body = { destinatarios: '' }) => ctx.request('/admin/api/ajustes', { method: 'PUT', cookie, body, headers });
  assert.equal((await put({ 'content-type': 'text/plain' })).status, 415);
  assert.equal((await put({ 'content-type': 'application/x-www-form-urlencoded' })).status, 415);
  assert.equal((await put({ origin: 'https://malo.example' })).status, 403);
  assert.equal((await put({ origin: 'null' })).status, 403);
  assert.equal((await put({ 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await put({ 'sec-fetch-site': 'same-site' })).status, 403);
  assert.equal((await put({ origin: ctx.base, 'sec-fetch-site': 'same-origin' })).status, 200);
  assert.equal((await ctx.login(PASSWORD, USER, { origin: 'https://malo.example' })).res.status, 403);
}));

test('cambiar contraseña: cierra las demás sesiones, renueva la actual y guarda solo scrypt', withApp({}, async (ctx) => {
  const other = await ctx.login();
  const mine = await ctx.login();
  const before = await (await ctx.request('/admin/api/estado', { cookie: mine.cookie })).json();
  assert.equal(before.claveInicial, true);

  const res = await change(ctx, mine.cookie, { actual: PASSWORD, nueva: NUEVA, repetir: NUEVA });
  assert.equal(res.status, 200);
  const renewed = ctx.cookieFrom(res);
  assert.equal((await ctx.request('/admin/api/estado', { cookie: other.cookie })).status, 401);
  assert.equal((await ctx.request('/admin/api/estado', { cookie: mine.cookie })).status, 401);
  const estado = await ctx.request('/admin/api/estado', { cookie: renewed });
  assert.equal(estado.status, 200);
  assert.equal((await estado.json()).claveInicial, false);

  const row = ctx.db.prepare('SELECT * FROM admin_credentials').get();
  assert.match(row.clave_hash, /^scrypt\$/);
  assert.ok(!JSON.stringify(row).includes(NUEVA) && !JSON.stringify(row).includes(PASSWORD));

  // La clave de la BD manda sobre la del entorno.
  assert.equal((await ctx.login(PASSWORD)).res.status, 401);
  assert.equal((await ctx.login(NUEVA)).res.status, 200);
}));

test('cambiar contraseña: errores por campo y límite de intentos con la actual', withApp({}, async (ctx) => {
  const { cookie } = await ctx.login();
  const errorsOf = async (body) => {
    const res = await change(ctx, cookie, body);
    assert.equal(res.status, 400);
    return Object.keys((await res.json()).errors);
  };
  assert.deepEqual(await errorsOf({}), ['actual', 'nueva', 'repetir']);
  assert.deepEqual(await errorsOf({ actual: PASSWORD, nueva: '1234567', repetir: '1234567' }), ['nueva']);
  assert.deepEqual(await errorsOf({ actual: PASSWORD, nueva: 'x'.repeat(129), repetir: 'x'.repeat(129) }), ['nueva']);
  assert.deepEqual(await errorsOf({ actual: PASSWORD, nueva: PASSWORD, repetir: PASSWORD }), ['nueva']);
  assert.deepEqual(await errorsOf({ actual: PASSWORD, nueva: NUEVA, repetir: 'distinta-3' }), ['repetir']);
  for (let i = 0; i < 5; i += 1) assert.deepEqual(await errorsOf({ actual: 'equivocada', nueva: NUEVA, repetir: NUEVA }), ['actual']);
  assert.equal((await change(ctx, cookie, { actual: PASSWORD, nueva: NUEVA, repetir: NUEVA })).status, 429);
  assert.equal((await ctx.request('/admin/api/estado', { cookie })).status, 200); // la sesión sigue viva
}));

test('reinicio: la clave del panel se conserva; si cambia ADMIN_PASSWORD vuelve a mandar la del entorno', async () => {
  const db = openDatabase(':memory:');
  const first = createAuth({ db, env: ENV, log: { info() {} } });
  const token = await first.changePassword(PASSWORD, NUEVA);

  const restarted = createAuth({ db, env: ENV, log: { info() {} } });
  assert.equal(await restarted.isValid(token), true);
  assert.equal(await restarted.login(USER, PASSWORD), null);

  const recovered = createAuth({ db, env: { ...ENV, ADMIN_PASSWORD: 'recuperada-9' }, log: { info() {} } });
  assert.equal(await recovered.isValid(token), false);
  assert.equal(await recovered.login(USER, NUEVA), null);
  assert.ok(await recovered.login(USER, 'recuperada-9'));
  assert.equal(recovered.usesInitialPassword(), true);
});

test('cambiar ADMIN_PASSWORD (sin clave propia) invalida las sesiones previas', async () => {
  const db = openDatabase(':memory:');
  const token = await createAuth({ db, env: ENV }).login(USER, PASSWORD);
  assert.equal(await createAuth({ db, env: ENV }).isValid(token), true);
  assert.equal(await createAuth({ db, env: { ...ENV, ADMIN_PASSWORD: 'distinta-123' } }).isValid(token), false);
});

test('hash scrypt: sal distinta cada vez y verificación correcta', async () => {
  const [a, b] = await Promise.all([hashPassword('contraseña'), hashPassword('contraseña')]);
  assert.notEqual(a, b);
  assert.equal(await verifyPassword('contraseña', a), true);
  assert.equal(await verifyPassword('contrasena', a), false);
});
