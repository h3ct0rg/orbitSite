// Rate-limit simple en memoria (ventana fija por IP). Suficiente para una sola instancia.
const MAX_ENTRIES = 5000;

/** Contador por clave con ventana fija. */
function createWindow({ windowMs, now }) {
  const hits = new Map(); // clave -> { count, resetAt }
  return {
    entry(key) {
      const t = now();
      if (hits.size > MAX_ENTRIES) {
        for (const [k, e] of hits) if (e.resetAt <= t) hits.delete(k);
      }
      let entry = hits.get(key);
      if (!entry || entry.resetAt <= t) {
        entry = { count: 0, resetAt: t + windowMs };
        hits.set(key, entry);
      }
      return entry;
    },
    retryAfter: (entry) => String(Math.max(1, Math.ceil((entry.resetAt - now()) / 1000))),
  };
}

export const clientIp = (req) => req.ip || req.socket?.remoteAddress || 'unknown';

export function createRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 5,
  now = () => Date.now(),
  onLimited = (req, res) => res.status(429).json({ ok: false, error: 'rate_limited' }),
} = {}) {
  const window = createWindow({ windowMs, now });

  return function rateLimit(req, res, next) {
    const entry = window.entry(clientIp(req));
    entry.count += 1;
    if (entry.count > max) {
      res.set('Retry-After', window.retryAfter(entry));
      return onLimited(req, res);
    }
    return next();
  };
}

/**
 * Límite que solo cuenta fallos (login, clave actual). El intento se reserva ANTES de comprobar la
 * clave y se devuelve si era correcta: así una ráfaga en paralelo no se cuela entre comprobaciones.
 */
export function createFailureLimiter({ windowMs = 15 * 60 * 1000, max = 5, now = () => Date.now() } = {}) {
  const window = createWindow({ windowMs, now });
  return {
    /** @returns {{ ok: true, refund: Function } | { ok: false, retryAfter: string }} */
    reserve(key) {
      const entry = window.entry(key);
      if (entry.count >= max) return { ok: false, retryAfter: window.retryAfter(entry) };
      entry.count += 1;
      let refunded = false;
      return {
        ok: true,
        refund() {
          if (!refunded) entry.count -= 1;
          refunded = true;
        },
      };
    },
  };
}
