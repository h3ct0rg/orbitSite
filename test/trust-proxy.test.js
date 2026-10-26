import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { resolveTrustProxy, DEFAULT_TRUST_PROXY } from '../server/trust-proxy.js';

const transport = { async sendMail() { return { messageId: 'x' }; } };
const ENV = { SMTP_USER: 'bot@orby.test' };

function quiet(fn) {
  const w = console.warn;
  const msgs = [];
  console.warn = (m) => msgs.push(String(m));
  try { return { result: fn(), msgs }; } finally { console.warn = w; }
}
const trustFn = (TRUST_PROXY) => quiet(() => createApp({ transport, env: { ...ENV, TRUST_PROXY } }).get('trust proxy fn'));

test('resolveTrustProxy: vacío → loopback; números; false', () => {
  assert.equal(resolveTrustProxy(undefined).value, DEFAULT_TRUST_PROXY);
  assert.equal(resolveTrustProxy('  ').value, DEFAULT_TRUST_PROXY);
  assert.equal(resolveTrustProxy('1').value, 1);
  assert.equal(resolveTrustProxy('false').value, false);
  assert.equal(resolveTrustProxy('0').value, false);
  assert.equal(resolveTrustProxy('loopback, uniquelocal').value, 'loopback, uniquelocal');
});

test('TRUST_PROXY=true / * / fuera de rango → nunca confía en todos (cae a loopback con aviso)', () => {
  for (const v of ['true', 'TRUE', '*', '99']) {
    const { result: fn, msgs } = trustFn(v);
    assert.equal(fn('203.0.113.9', 0), false, v);
    assert.equal(fn('127.0.0.1', 0), true, v);
    assert.equal(msgs.length, 1, v);
  }
});

test('TRUST_PROXY inválido (IP mala) → no rompe el arranque y usa loopback', () => {
  const { result: fn, msgs } = trustFn('999.1.1.1');
  assert.equal(fn('203.0.113.9', 0), false);
  assert.equal(fn('127.0.0.1', 0), true);
  assert.match(msgs[0], /inválido/);
});

test('sin TRUST_PROXY solo se confía en loopback (IP pública no puede falsificar X-Forwarded-For)', () => {
  const { result: fn } = trustFn(undefined);
  assert.equal(fn('127.0.0.1', 0), true);
  assert.equal(fn('172.18.0.1', 0), false);
  assert.equal(fn('203.0.113.9', 0), false);
});

test('"loopback, uniquelocal" (default del compose) confía en la red Docker, no en IPs públicas', () => {
  const { result: fn } = trustFn('loopback, uniquelocal');
  assert.equal(fn('172.18.0.1', 0), true);
  assert.equal(fn('10.0.0.5', 0), true);
  assert.equal(fn('203.0.113.9', 0), false);
});

test('rate-limit por visitante real detrás de proxy de confianza; sin confianza, X-Forwarded-For se ignora', async () => {
  const run = async (TRUST_PROXY) => {
    const { result: app } = quiet(() => createApp({ transport, env: { ...ENV, TRUST_PROXY }, rateLimit: { windowMs: 60_000, max: 1 } }));
    const srv = app.listen(0, '127.0.0.1');
    await new Promise((r) => srv.once('listening', r));
    const url = `http://127.0.0.1:${srv.address().port}/api/contact`;
    const send = (ip) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': ip }, body: '{}' }).then((r) => r.status);
    const log = console.info;
    console.info = () => {};
    try {
      return [await send('198.51.100.1'), await send('198.51.100.2')];
    } finally {
      console.info = log;
      srv.close();
    }
  };
  // Proxy en loopback (default): cada visitante tiene su propio cupo (400 = pasó el limitador).
  assert.deepEqual(await run(undefined), [400, 400]);
  // Sin confianza: todos comparten la IP del proxy → el segundo queda limitado.
  assert.deepEqual(await run('false'), [400, 429]);
});

test('GET /healthz → 200 {ok:true} sin caché', async () => {
  const app = createApp({ transport, env: ENV });
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  try {
    const res = await fetch(`http://127.0.0.1:${srv.address().port}/healthz`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
    assert.equal(res.headers.get('cache-control'), 'no-store');
  } finally {
    srv.close();
  }
});
