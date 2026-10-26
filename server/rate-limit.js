// Rate-limit simple en memoria (ventana fija por IP). Suficiente para una sola instancia.
export function createRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 5,
  now = () => Date.now(),
  onLimited = (req, res) => res.status(429).json({ ok: false, error: 'rate_limited' }),
} = {}) {
  const hits = new Map(); // ip -> { count, resetAt }

  function sweep(t) {
    for (const [ip, entry] of hits) if (entry.resetAt <= t) hits.delete(ip);
  }

  return function rateLimit(req, res, next) {
    const t = now();
    if (hits.size > 5000) sweep(t);
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    let entry = hits.get(ip);
    if (!entry || entry.resetAt <= t) {
      entry = { count: 0, resetAt: t + windowMs };
      hits.set(ip, entry);
    }
    entry.count += 1;
    if (entry.count > max) {
      res.set('Retry-After', String(Math.ceil((entry.resetAt - t) / 1000)));
      return onLimited(req, res);
    }
    return next();
  };
}
