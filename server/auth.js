// Acceso al panel: credenciales, sesiones y protección de las peticiones que modifican datos.
import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { transaction } from './db.js';

export const MIN_PASSWORD = 8;
export const MAX_PASSWORD = 128;
export const SESSION_MS = 12 * 60 * 60 * 1000;
export const COOKIE_NAME = 'orby_admin';

const SCRYPT = { N: 16384, r: 8, p: 1 }; // ~16 MB por cálculo
const KEY_LENGTH = 32;
const MAX_QUEUE = 20;

const scryptAsync = promisify(scrypt);
const sha256 = (value) => createHash('sha256').update(value).digest();
// La misma clave tecleada en distintos sistemas puede llegar con la "ñ" compuesta o descompuesta.
const normalize = (password) => String(password ?? '').normalize('NFC');
const sameText = (a, b) => timingSafeEqual(sha256(a), sha256(b));

// Un cálculo scrypt a la vez: en paralelo agotarían la memoria del contenedor.
let queue = Promise.resolve();
let queued = 0;
function derive(password, salt, { N, r, p }) {
  if (queued >= MAX_QUEUE) return Promise.reject(Object.assign(new Error('busy'), { code: 'EBUSY' }));
  queued += 1;
  const job = queue.then(() => scryptAsync(normalize(password), salt, KEY_LENGTH, { N, r, p }));
  queue = job.catch(() => {}).then(() => { queued -= 1; });
  return job;
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await derive(password, salt, SCRYPT);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), key.toString('base64')].join('$');
}

export async function verifyPassword(password, stored) {
  const [kind, N, r, p, salt, key] = String(stored).split('$');
  if (kind !== 'scrypt' || !key) return false;
  const expected = Buffer.from(key, 'base64');
  const actual = await derive(password, Buffer.from(salt, 'base64'), { N: Number(N), r: Number(r), p: Number(p) });
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** Motivo por el que /admin queda deshabilitado, o '' si las credenciales de entorno sirven. */
export function adminDisabledReason(env) {
  if (!String(env.ADMIN_USER ?? '').trim()) return 'falta ADMIN_USER (el correo con el que se entra)';
  if (!env.ADMIN_PASSWORD) return 'falta ADMIN_PASSWORD';
  if (normalize(env.ADMIN_PASSWORD).length < MIN_PASSWORD) return `ADMIN_PASSWORD debe tener al menos ${MIN_PASSWORD} caracteres`;
  return '';
}

/** Valida el formulario de cambio de clave. Devuelve errores por campo (vacío = correcto). */
export function validatePasswordChange({ actual, nueva, repetir } = {}) {
  const errors = {};
  if (typeof actual !== 'string' || !actual) errors.actual = 'Escribe tu contraseña actual.';
  if (typeof nueva !== 'string' || !nueva) errors.nueva = 'Escribe la contraseña nueva.';
  else if (normalize(nueva).length < MIN_PASSWORD) errors.nueva = `Usa al menos ${MIN_PASSWORD} caracteres.`;
  else if (normalize(nueva).length > MAX_PASSWORD) errors.nueva = `Usa como máximo ${MAX_PASSWORD} caracteres.`;
  else if (nueva === actual) errors.nueva = 'La contraseña nueva debe ser distinta de la actual.';
  if (typeof repetir !== 'string' || !repetir) errors.repetir = 'Repite la contraseña nueva.';
  else if (!errors.nueva && repetir !== nueva) errors.repetir = 'Las dos contraseñas nuevas no coinciden.';
  return errors;
}

export function createAuth({ db, env, now = () => Date.now(), log = console }) {
  const user = String(env.ADMIN_USER).trim().toLowerCase();
  const envPassword = normalize(env.ADMIN_PASSWORD);

  const readCredentials = () => db.prepare('SELECT clave_hash, entorno_hash FROM admin_credentials WHERE id = 1').get();
  let panelHash = readCredentials()?.clave_hash ?? '';

  // Recuperación de acceso: si ADMIN_PASSWORD ya no es la que había al cambiar la clave en el
  // panel, vuelve a mandar la del entorno y se cierran todas las sesiones.
  const ready = (async () => {
    const row = readCredentials();
    if (!row || (await verifyPassword(envPassword, row.entorno_hash))) return;
    transaction(db, () => {
      db.exec('DELETE FROM admin_credentials');
      db.exec('DELETE FROM admin_sessions');
    });
    panelHash = '';
    log.info('[admin] ADMIN_PASSWORD cambió: vuelve a valer la contraseña del entorno y se cerraron las sesiones.');
  })();
  ready.catch(() => {}); // quien espere `ready` recibe el error; aquí solo se evita el rechazo sin manejar

  const checkPassword = async (password) =>
    (panelHash ? verifyPassword(password, panelHash) : sameText(normalize(password), envPassword));

  // Liga la sesión a la credencial vigente sin guardar nada atacable: la clave del HMAC es el propio token.
  const credentialTag = (token) => createHmac('sha256', token).update(`${user}\0${panelHash || envPassword}`).digest('hex');
  const tokenHash = (token) => sha256(token).toString('hex');

  function createSession() {
    const token = randomBytes(32).toString('base64url');
    const t = now();
    db.prepare('DELETE FROM admin_sessions WHERE caduca_en <= ?').run(t);
    db.prepare('INSERT INTO admin_sessions (token_hash, credencial, creada_en, caduca_en) VALUES (?, ?, ?, ?)')
      .run(tokenHash(token), credentialTag(token), t, t + SESSION_MS);
    return token;
  }

  return {
    ready,
    user,
    /** true mientras se siga usando la contraseña inicial (la del entorno). */
    usesInitialPassword: () => !panelHash,
    /** Devuelve el token de una sesión nueva, o null si usuario o clave no son correctos. */
    async login(usuario, clave) {
      await ready;
      const userOk = sameText(String(usuario ?? '').trim().toLowerCase(), user);
      const passwordOk = await checkPassword(clave);
      return userOk && passwordOk ? createSession() : null;
    },
    async isValid(token) {
      if (!/^[A-Za-z0-9_-]{43}$/.test(token ?? '')) return false;
      await ready;
      const row = db.prepare('SELECT credencial, caduca_en FROM admin_sessions WHERE token_hash = ?').get(tokenHash(token));
      return Boolean(row) && row.caduca_en > now() && sameText(row.credencial, credentialTag(token));
    },
    logout: (token) => db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(tokenHash(token)),
    /** Cambia la clave, cierra todas las sesiones y devuelve el token de la nueva (null si `actual` no es correcta). */
    async changePassword(actual, nueva) {
      await ready;
      if (!(await checkPassword(actual))) return null;
      const claveHash = await hashPassword(nueva);
      const entornoHash = await hashPassword(envPassword);
      return transaction(db, () => {
        db.prepare('INSERT OR REPLACE INTO admin_credentials (id, clave_hash, entorno_hash, actualizado_en) VALUES (1, ?, ?, ?)')
          .run(claveHash, entornoHash, now());
        db.exec('DELETE FROM admin_sessions');
        panelHash = claveHash;
        return createSession();
      });
    },
  };
}

/* ---------- Ayudas HTTP ---------- */

export function readToken(req) {
  for (const part of String(req.headers.cookie ?? '').split(';')) {
    const [name, value] = part.trim().split('=');
    if (name === COOKIE_NAME) return value ?? '';
  }
  return '';
}

const cookieOptions = (req) => ({ httpOnly: true, sameSite: 'strict', path: '/admin', secure: req.secure });
export const setSessionCookie = (req, res, token) => res.cookie(COOKIE_NAME, token, { ...cookieOptions(req), maxAge: SESSION_MS });
export const clearSessionCookie = (req, res) => res.clearCookie(COOKIE_NAME, cookieOptions(req));

/** Anti-CSRF: toda petición que modifica datos debe ser JSON y venir de este mismo sitio. */
export function requireSameOrigin(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD') return next();
  if (!/^application\/json\s*(;|$)/i.test(req.get('content-type') ?? '')) {
    return res.status(415).json({ ok: false, error: 'unsupported_media_type' });
  }
  const site = req.get('sec-fetch-site');
  const origin = req.get('origin');
  let sameHost = true;
  if (origin) {
    try { sameHost = new URL(origin).hostname === req.hostname; } catch { sameHost = false; }
  }
  if (!sameHost || (site && site !== 'same-origin')) return res.status(403).json({ ok: false, error: 'cross_site' });
  return next();
}
