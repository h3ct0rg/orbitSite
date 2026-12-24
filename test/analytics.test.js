import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createAnalytics, isBot, normalizePath, parseUserAgent, referrerHost } from '../server/analytics.js';
import { openDatabase } from '../server/db.js';
import { createMetrics, parseRange, sourceName } from '../server/metrics.js';
import { dayOf, dayStart, isoToDay, weekdayOf } from '../server/time.js';
import { UA, muteConsole, startApp } from './helpers.js';

let restore;
before(() => { restore = muteConsole(); });
after(() => restore());

const MIN = 60_000;
const NOON = dayStart(isoToDay('2026-12-23')) + 12 * 60 * MIN; // miércoles, 12:00 en Bolivia
let seq = 0;
const newId = () => (seq += 1).toString(16).padStart(32, '0');
const setup = () => {
  const db = openDatabase(':memory:');
  const analytics = createAnalytics({ db, paths: ['/', '/privacidad'] });
  const send = (payload, now, { ip = '10.0.0.1', ua = UA } = {}) => analytics.record(payload, { ip, ua, host: 'orby.test', now });
  const view = (now, opts, vista = {}) => { const id = newId(); send({ id, vista: { ruta: '/', ...vista } }, now, opts); return id; };
  return { db, analytics, send, view, count: (t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n };
};

test('visita: misma persona con menos de 30 min de inactividad; más tarde es otra visita, no otro visitante', () => {
  const s = setup();
  s.view(NOON);
  s.view(NOON + 29 * MIN);
  assert.equal(s.count('visits'), 1);
  s.view(NOON + 60 * MIN);
  assert.equal(s.count('visits'), 2);
  s.view(NOON + 61 * MIN, { ip: '10.0.0.2' });
  const { kpis } = createMetrics(s.db)(parseRange({ rango: 'hoy' }, NOON + 62 * MIN), NOON + 62 * MIN);
  assert.equal(kpis.vistas, 4);
  assert.equal(kpis.visitas, 3);
  assert.equal(kpis.visitantes, 2);
});

test('privacidad: no se guarda IP ni UA, y la sal anterior se borra al cambiar de día', () => {
  const s = setup();
  s.view(NOON);
  const salt = Buffer.from(s.db.prepare('SELECT sal FROM analytics_salt').get().sal);
  const dump = JSON.stringify([...s.db.prepare('SELECT * FROM visits').all(), ...s.db.prepare('SELECT * FROM pageviews').all()]);
  assert.ok(!dump.includes('10.0.0.1') && !dump.includes('Mozilla'));
  s.view(NOON + 24 * 60 * MIN);
  const salts = s.db.prepare('SELECT sal FROM analytics_salt').all();
  assert.equal(salts.length, 1);
  assert.notDeepEqual(Buffer.from(salts[0].sal), salt);
  const ids = s.db.prepare('SELECT hex(visitante) AS v FROM visits').all().map((r) => r.v);
  assert.notEqual(ids[0], ids[1]);
});

test('actividad: acumulada sin duplicar, acotada al tiempo real y con listas blancas', () => {
  const s = setup();
  const id = s.view(NOON);
  s.send({ id, visible: 9000, scroll: 40, secciones: { proyectos: 4000, inventada: 5000, faq: 500 }, eventos: [{ t: 'cta', n: 'hero' }, { t: 'cta', n: '<script>' }, { t: 'otro' }] }, NOON + 10_000);
  s.send({ id, visible: 999_999_999, scroll: 900, secciones: { proyectos: 7000 }, eventos: [{ t: 'form_inicio' }] }, NOON + 20_000);
  const daily = s.db.prepare('SELECT seccion, vistas, ms FROM section_daily').all().map((r) => ({ ...r }));
  assert.deepEqual(daily, [{ seccion: 'proyectos', vistas: 1, ms: 7000 }]);
  const pv = s.db.prepare('SELECT visible_ms, scroll FROM pageviews').get();
  assert.equal(pv.scroll, 100);
  assert.ok(pv.visible_ms <= 25_000);
  assert.equal(s.count('events'), 2);
  const visit = s.db.prepare('SELECT vio_proyectos, vio_contacto, inicio_form, envio_form FROM visits').get();
  assert.deepEqual({ ...visit }, { vio_proyectos: 1, vio_contacto: 1, inicio_form: 1, envio_form: 0 });
});

test('ver la portada no cuenta como empezar el formulario', () => {
  const s = setup();
  const id = s.view(NOON);
  s.send({ id, secciones: { inicio: 5000 } }, NOON + 10_000);
  assert.equal(s.db.prepare('SELECT inicio_form AS f FROM visits').get().f, 0);
});

test('se descartan robots, vistas inexistentes, páginas que no existen e ids mal formados', () => {
  const s = setup();
  s.view(NOON, { ua: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' });
  s.view(NOON, undefined, { ruta: '/wp-login.php' });
  s.send({ id: newId(), eventos: [{ t: 'cta', n: 'hero' }] }, NOON);
  assert.equal(s.send({ id: 'corto', vista: { ruta: '/' } }, NOON), false);
  assert.equal(s.count('pageviews') + s.count('events'), 0);
});

test('retención: borra tráfico antiguo y jamás consultas', () => {
  const s = setup();
  const id = s.view(NOON);
  s.send({ id, secciones: { faq: 3000 }, eventos: [{ t: 'cta', n: 'hero' }] }, NOON + 5000);
  s.db.prepare("INSERT INTO contacts (creada_en, nombre, email, tipo, mensaje) VALUES (?, 'A', 'a@b.co', 'otro', 'x')").run(NOON);
  s.analytics.maintain(NOON + 731 * 24 * 60 * MIN);
  for (const t of ['visits', 'pageviews', 'events', 'section_views', 'section_daily', 'analytics_salt']) assert.equal(s.count(t), 0, t);
  assert.equal(s.count('contacts'), 1);
});

test('métricas: serie, mapa de calor en hora de Bolivia, clics y comparación a la misma hora', () => {
  const s = setup();
  const day = 24 * 60 * MIN;
  s.view(NOON - day, { ip: '1.1.1.1' }); // ayer a las 12:00: entra en la comparación
  s.view(NOON - day + 5 * 60 * MIN, { ip: '1.1.1.2' }); // ayer a las 17:00: hoy aún no son las 17:00
  const id = s.view(NOON, {}, { ref: 'https://l.facebook.com/x', utm: { source: 'ig', campaign: 'navidad' } });
  s.send({ id, eventos: [{ t: 'cta', n: 'proyecto-simba' }, { t: 'cta', n: 'hero' }] }, NOON + 5000);
  const now = NOON + 60 * MIN;
  const today = createMetrics(s.db)(parseRange({ rango: 'hoy' }, now), now);
  assert.equal(today.anterior.vistas, 1);
  assert.equal(today.evolucion.puntos.length, 24);
  assert.equal(today.evolucion.puntos[12].vistas, 1);
  assert.equal(today.calor[2][12], 1); // miércoles
  assert.deepEqual(today.proyectos.map((p) => ({ ...p })), [{ nombre: 'simba', n: 1 }]);
  assert.equal(today.botones[0].nombre, 'hero');
  assert.deepEqual(today.procedencia, [{ nombre: 'Facebook', n: 1 }]);
  assert.equal(today.campanas[0].campana, 'navidad');
  const year = createMetrics(s.db)(parseRange({ rango: '365' }, now), now);
  assert.equal(year.evolucion.unidad, 'mes');
  assert.equal(year.evolucion.puntos.reduce((n, p) => n + p.vistas, 0), 3);
});

test('métricas con la BD vacía: ceros, sin errores', () => {
  const m = createMetrics(openDatabase(':memory:'))(parseRange({}, NOON), NOON);
  assert.equal(m.kpis.vistas, 0);
  assert.equal(m.kpis.conversion, null);
  assert.equal(m.evolucion.puntos.length, 30);
  assert.equal(m.embudo.envio, 0);
});

test('rangos: preajustes, personalizado y valores no válidos', () => {
  const today = dayOf(NOON);
  assert.deepEqual(parseRange({ rango: '7' }, NOON), { desde: today - 6, hasta: today });
  assert.deepEqual(parseRange({ desde: '2026-12-01', hasta: '2027-01-15' }, NOON), { desde: isoToDay('2026-12-01'), hasta: today });
  for (const q of [{ rango: 'x' }, { rango: 'constructor' }, { desde: '2026-02-30', hasta: '2026-03-01' }, { desde: '2026-12-20', hasta: '2026-12-01' }, { desde: '2020-01-01', hasta: '2026-01-01' }, { desde: '2026-12-01' }]) {
    assert.equal(parseRange(q, NOON), null, JSON.stringify(q));
  }
  assert.equal(weekdayOf(today), 2);
});

test('lectura de User-Agent, rutas y procedencia', () => {
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
  assert.deepEqual(parseUserAgent(iphone, true), { dispositivo: 'movil', navegador: 'Safari', sistema: 'iOS' });
  assert.deepEqual(parseUserAgent(mac, true), { dispositivo: 'tablet', navegador: 'Safari', sistema: 'iOS' });
  assert.deepEqual(parseUserAgent(UA), { dispositivo: 'computadora', navegador: 'Chrome', sistema: 'Windows' });
  assert.equal(isBot('Mozilla/5.0 (Linux; Android 11; CUBOT X50) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36'), false);
  assert.equal(isBot(''), true);
  assert.equal(normalizePath('/index.html'), '/');
  assert.equal(normalizePath('/privacidad.html?x=1'), '/privacidad');
  assert.equal(referrerHost('https://www.orby.test/a', 'orby.test'), '');
  assert.equal(referrerHost('javascript:alert(1)'), '');
  assert.equal(sourceName('', ''), 'Directo');
  assert.equal(sourceName('google.com.bo', ''), 'Google');
});

test('POST /api/evento: 204 con texto de sendBeacon, 400 mal formado, 413 grande, 405 con GET', async () => {
  const ctx = await startApp();
  try {
    const post = (body, headers = {}) => ctx.request('/api/evento', { method: 'POST', body, headers: { 'user-agent': UA, ...headers } });
    const vista = JSON.stringify({ id: newId(), vista: { ruta: '/' } });
    assert.equal((await post(vista, { 'content-type': 'text/plain;charset=UTF-8' })).status, 204);
    assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM pageviews').get().n, 1);
    assert.equal((await post(JSON.stringify({ id: newId(), vista: { ruta: '/' } }), { 'sec-fetch-site': 'cross-site' })).status, 204);
    assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM pageviews').get().n, 1);
    assert.equal((await post('{mal')).status, 400);
    assert.equal((await post('null')).status, 400);
    assert.equal((await post('x'.repeat(5000))).status, 413);
    assert.equal((await ctx.request('/api/evento')).status, 405);
    let last;
    for (let i = 0; i < 240; i += 1) last = await post(vista);
    assert.equal(last.status, 429);
  } finally { await ctx.close(); }
});
