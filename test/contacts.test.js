import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { csvCell } from '../server/contacts.js';
import { createTransportFromEnv } from '../server/mailer.js';
import { parseRecipients } from '../server/notifier.js';
import { muteConsole, startApp } from './helpers.js';

let restore;
before(() => { restore = muteConsole(); });
after(() => restore());
const withApp = (options, fn) => async () => {
  const ctx = await startApp(options);
  try { await fn(ctx); } finally { await ctx.close(); }
};
const rows = (ctx) => ctx.db.prepare('SELECT * FROM contacts ORDER BY id').all();
const settle = (ctx) => ctx.app.locals.notifier.drain();
const smtpError = (code, responseCode) => Object.assign(new Error('fallo'), { code, responseCode });

test('se guarda y responde 200 sin esperar al correo; luego queda "enviado"', withApp({}, async (ctx) => {
  let release;
  ctx.transport.gate = new Promise((r) => { release = r; });
  assert.equal((await ctx.contact()).status, 200);
  assert.equal(rows(ctx)[0].correo, 'pendiente');
  assert.equal(await ctx.app.locals.notifier.drain(20), false); // la espera tiene tope
  release();
  assert.equal(await settle(ctx), true);
  assert.equal(rows(ctx)[0].correo, 'enviado');
  assert.equal(rows(ctx)[0].nombre, 'Ana Pérez');
}));

test('si falla el correo la consulta queda guardada, con el código técnico', withApp({}, async (ctx) => {
  ctx.transport.error = smtpError('EAUTH', 535);
  const res = await ctx.contact();
  assert.equal(res.status, 200);
  await settle(ctx);
  assert.equal(rows(ctx)[0].correo, 'fallido');
  assert.equal(rows(ctx)[0].correo_error, 'EAUTH 535');
}));

test('si falla la BD se envía el correo; si fallan ambos → 502', async () => {
  for (const breakDb of [(ctx) => ctx.db.exec('DROP TABLE contacts'), null]) {
    const ctx = await startApp(breakDb ? {} : { db: null });
    try {
      breakDb?.(ctx);
      assert.equal((await ctx.contact()).status, 200);
      assert.equal(ctx.transport.sent.length, 1);
      ctx.transport.error = smtpError('ETIMEDOUT');
      const res = await ctx.contact();
      assert.equal(res.status, 502);
      assert.deepEqual(await res.json(), { ok: false, error: 'send_failed' });
    } finally { await ctx.close(); }
  }
});

test('sin BD la web sigue en pie y el panel avisa', withApp({ db: null }, async (ctx) => {
  assert.equal((await ctx.request('/')).status, 200);
  assert.equal((await ctx.request('/admin')).status, 503);
  assert.equal((await ctx.request('/api/evento', { method: 'POST', body: {} })).status, 204);
}));

test('honeypot: ni guarda ni envía', withApp({}, async (ctx) => {
  assert.equal((await ctx.contact({ website: 'spam' })).status, 200);
  await settle(ctx);
  assert.equal(rows(ctx).length, 0);
  assert.equal(ctx.transport.sent.length, 0);
}));

test('panel: búsqueda sin acentos, filtros, estado, detalle y borrado', withApp({}, async (ctx) => {
  await ctx.contact();
  await ctx.contact({ nombre: 'Luis 100%', email: 'luis@otra.com' });
  await settle(ctx);
  const { cookie } = await ctx.login();
  const list = async (qs) => (await (await ctx.request(`/admin/api/consultas?${qs}`, { cookie })).json());
  assert.equal((await list('')).total, 2);
  assert.equal((await list('q=perez')).items[0].nombre, 'Ana Pérez');
  assert.equal((await list('q=100%25')).total, 1);
  assert.equal((await list('q=zzz')).total, 0);
  const patch = (estado) => ctx.request('/admin/api/consultas/1', { method: 'PATCH', cookie, body: { estado } });
  assert.equal((await patch('inventado')).status, 400);
  assert.equal((await patch('atendida')).status, 200);
  assert.equal((await list('estado=atendida')).total, 1);
  assert.match((await (await ctx.request('/admin/api/consultas/1', { cookie })).json()).consulta.mensaje, /inventario/);
  assert.equal((await ctx.request('/admin/api/consultas/1', { method: 'DELETE', cookie, body: {} })).status, 200);
  assert.equal((await ctx.request('/admin/api/consultas/1', { cookie })).status, 404);
}));

test('panel: reenviar solo si no está enviado', withApp({}, async (ctx) => {
  ctx.transport.error = smtpError('ETIMEDOUT');
  await ctx.contact();
  await settle(ctx);
  const { cookie } = await ctx.login();
  assert.equal((await (await ctx.request('/admin/api/estado', { cookie })).json()).fallidos, 1);
  const resend = () => ctx.request('/admin/api/consultas/1/reenviar', { method: 'POST', cookie, body: {} });
  assert.deepEqual(await (await resend()).json(), { ok: true, correo: 'fallido', error: 'ETIMEDOUT' });
  ctx.transport.error = null;
  assert.equal((await (await resend()).json()).correo, 'enviado');
  assert.equal((await resend()).status, 409);
  assert.equal(ctx.transport.sent.length, 1);
}));

test('destinatarios: se validan, se usan en el siguiente aviso y vacío vuelve al predeterminado', withApp({}, async (ctx) => {
  const { cookie } = await ctx.login();
  const put = (destinatarios) => ctx.request('/admin/api/ajustes', { method: 'PUT', cookie, body: { destinatarios } });
  assert.equal((await put('a@b.com\r\nBcc: x@y.com')).status, 400);
  assert.equal((await put('no-es-correo')).status, 400);
  assert.equal((await put(['a@b.com'])).status, 400);
  assert.equal((await put('uno@x.com, dos@y.com')).status, 200);
  await ctx.contact();
  await settle(ctx);
  assert.equal(ctx.transport.sent[0].to, 'uno@x.com, dos@y.com');
  assert.equal((await ctx.request('/admin/api/ajustes/correo-prueba', { method: 'POST', cookie, body: {} })).status, 200);
  assert.equal(ctx.transport.sent[1].to, 'uno@x.com, dos@y.com');
  await put('');
  await ctx.contact();
  await settle(ctx);
  assert.equal(ctx.transport.sent[2].to, 'inbox@orby.test');
}));

test('parseRecipients: máximo 5 y sin repetidos', () => {
  assert.deepEqual(parseRecipients('a@b.com, a@b.com').list, ['a@b.com']);
  assert.equal(parseRecipients('1@b.com,2@b.com,3@b.com,4@b.com,5@b.com,6@b.com').ok, false);
});

test('CSV: BOM, comillas y fórmulas neutralizadas', withApp({}, async (ctx) => {
  for (const c of ['=', '+', '-', '@', '\t', '\r']) assert.equal(csvCell(`${c}1`), `"'${c}1"`);
  assert.equal(csvCell('di "hola"'), '"di ""hola"""');
  await ctx.contact({ nombre: '=HYPERLINK("http://x")' });
  const { cookie } = await ctx.login();
  const res = await ctx.request('/admin/api/consultas.csv', { cookie });
  assert.match(res.headers.get('content-type'), /text\/csv/);
  assert.match(res.headers.get('content-disposition'), /attachment; filename="?consultas-/);
  const bytes = Buffer.from(await res.arrayBuffer());
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.ok(bytes.toString().includes(`"'=HYPERLINK(""http://x"")"`));
}));

/* ---------- SMTP con puerto alternativo ---------- */

/** Servidor SMTP mínimo. `dropAt` corta la conexión al recibir ese comando; `noAuth` rechaza la clave. */
async function fakeSmtp({ dropAt, noAuth } = {}) {
  const stats = { connections: 0, messages: 0 };
  const server = net.createServer((socket) => {
    stats.connections += 1;
    socket.on('error', () => {});
    if (dropAt === 'CONNECT') return socket.destroy();
    let inData = false;
    socket.write('220 prueba\r\n');
    return socket.on('data', (chunk) => {
      const text = chunk.toString();
      if (inData) {
        if (dropAt === 'BODY') return socket.destroy();
        if (text.endsWith('\r\n.\r\n')) { inData = false; stats.messages += 1; socket.write('250 ok\r\n'); }
        return undefined;
      }
      const cmd = text.slice(0, 4).toUpperCase();
      if (cmd === 'EHLO') return socket.write('250-prueba\r\n250 AUTH PLAIN\r\n');
      if (cmd === 'AUTH') return socket.write(noAuth ? '535 no\r\n' : '235 ok\r\n');
      if (cmd === 'DATA') { inData = true; return socket.write('354 adelante\r\n'); }
      return socket.write('250 ok\r\n');
    });
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  return { stats, port: server.address().port, close: () => server.close() };
}

async function sendVia(primary, fallback) {
  const env = { SMTP_HOST: '127.0.0.1', SMTP_PORT: String(primary.port), SMTP_SECURE: 'false', SMTP_FALLBACK_PORT: String(fallback.port), SMTP_USER: 'u@x.test', SMTP_PASS: 'p' };
  // Solo en la prueba: el servidor falso no habla TLS.
  const transport = createTransportFromEnv(env, { requireTLS: false, socketTimeout: 2000 });
  try {
    await transport.sendMail({ from: 'u@x.test', to: 'd@x.test', subject: 's', text: 't' });
    return 'ok';
  } catch (err) {
    return err.code;
  } finally {
    primary.close();
    fallback.close();
  }
}

test('SMTP: sin conexión por el puerto principal, sale por el alternativo', async () => {
  const [a, b] = [await fakeSmtp({ dropAt: 'CONNECT' }), await fakeSmtp()];
  assert.equal(await sendVia(a, b), 'ok');
  assert.equal(b.stats.messages, 1);
});

test('SMTP: ni clave rechazada ni corte al transmitir usan el alternativo', async () => {
  for (const options of [{ noAuth: true }, { dropAt: 'BODY' }]) {
    const [a, b] = [await fakeSmtp(options), await fakeSmtp()];
    assert.notEqual(await sendVia(a, b), 'ok');
    assert.equal(a.stats.connections, 1);
    assert.equal(b.stats.connections, 0);
  }
});

test('SMTP: con SMTP_SECURE=false se exige STARTTLS', async () => {
  const smtp = await fakeSmtp();
  const transport = createTransportFromEnv({ SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.port), SMTP_SECURE: 'false', SMTP_USER: 'u@x.test', SMTP_PASS: 'p' });
  await assert.rejects(transport.sendMail({ from: 'u@x.test', to: 'd@x.test', text: 't' }));
  assert.equal(smtp.stats.messages, 0);
  smtp.close();
});

