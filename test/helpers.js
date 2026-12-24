// Utilidades compartidas de las pruebas: app en memoria, transporte falso y cliente del panel.
import { createApp } from '../server/app.js';
import { openDatabase } from '../server/db.js';

export const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
export const USER = 'duena@ejemplo.test';
export const PASSWORD = 'clave-de-prueba-1';
export const ENV = {
  SMTP_USER: 'bot@orby.test', CONTACT_TO: 'inbox@orby.test', MAIL_FROM_NAME: 'Orby Technologic',
  ADMIN_USER: USER, ADMIN_PASSWORD: PASSWORD,
};

export const validContact = (extra = {}) => ({
  nombre: 'Ana Pérez', email: 'ana@empresa.com', empresa: '', tipo: 'integraciones', presupuesto: '', plazo: 'urgente',
  mensaje: 'Queremos conectar la tienda en línea con el inventario.', consentimiento: true, website: '', ...extra,
});

/** Transporte falso. `error` hace fallar el envío; `gate` lo deja en espera. */
export const fakeTransport = () => ({
  sent: [], error: null, gate: null,
  async sendMail(msg) {
    if (this.gate) await this.gate;
    if (this.error) throw this.error;
    this.sent.push(msg);
    return { messageId: 'x' };
  },
});

export function muteConsole() {
  const original = { info: console.info, error: console.error, warn: console.warn };
  for (const k of Object.keys(original)) console[k] = () => {};
  return () => Object.assign(console, original);
}

/** Levanta la app en un puerto libre. */
export async function startApp({ env = ENV, db = openDatabase(':memory:'), transport = fakeTransport(), rateLimit = { max: 1000 } } = {}) {
  const app = createApp({ transport, env, db, rateLimit });
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;

  const request = (path, { method = 'GET', body, cookie, headers = {} } = {}) => fetch(`${base}${path}`, {
    method,
    redirect: 'manual',
    headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(cookie ? { cookie } : {}), ...headers },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  const cookieFrom = (res) => (res.headers.get('set-cookie') ?? '').split(';')[0];
  const login = async (clave = PASSWORD, usuario = USER, headers) => {
    const res = await request('/admin/api/login', { method: 'POST', body: { usuario, clave }, headers });
    return { res, cookie: cookieFrom(res) };
  };
  return {
    app, db, transport, base, request, login, cookieFrom,
    contact: (extra) => request('/api/contact', { method: 'POST', body: validContact(extra) }),
    close: () => new Promise((r) => { server.close(r); server.closeAllConnections(); }),
  };
}
