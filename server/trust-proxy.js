// Resolución segura de TRUST_PROXY (Express 'trust proxy').
// Nunca se confía en "cualquiera" (true / *): permitiría falsificar la IP con X-Forwarded-For
// y saltarse el rate-limit. Valores admitidos:
//   (vacío)            → 'loopback' (proxy en el mismo host, p. ej. nginx → 127.0.0.1)
//   false | 0          → no confiar en ningún proxy
//   1..10              → número de saltos de proxy delante de la app
//   lista de nombres/IP/CIDR → p. ej. 'loopback, uniquelocal' o '10.0.0.0/8'
export const DEFAULT_TRUST_PROXY = 'loopback';
const MAX_HOPS = 10;

/** @returns {{ value: string|number|false, warning?: string }} */
export function resolveTrustProxy(raw) {
  const v = String(raw ?? '').trim();
  if (!v) return { value: DEFAULT_TRUST_PROXY };
  const lower = v.toLowerCase();
  if (lower === 'false' || lower === '0') return { value: false };
  if (lower === 'true' || v === '*') {
    return { value: DEFAULT_TRUST_PROXY, warning: `TRUST_PROXY=${v} permitiría falsificar la IP; se usa "${DEFAULT_TRUST_PROXY}".` };
  }
  if (/^\d+$/.test(v)) {
    const n = Number(v);
    if (n >= 1 && n <= MAX_HOPS) return { value: n };
    return { value: DEFAULT_TRUST_PROXY, warning: `TRUST_PROXY=${v} fuera de rango (1-${MAX_HOPS}); se usa "${DEFAULT_TRUST_PROXY}".` };
  }
  return { value: v };
}

/** Aplica TRUST_PROXY a la app; si el valor no compila (IP/CIDR inválido) cae al valor seguro. */
export function applyTrustProxy(app, raw, warn = (msg) => console.warn(`[server] ${msg}`)) {
  const { value, warning } = resolveTrustProxy(raw);
  try {
    app.set('trust proxy', value);
  } catch {
    app.set('trust proxy', DEFAULT_TRUST_PROXY);
    warn(`TRUST_PROXY inválido ("${raw}"); se usa "${DEFAULT_TRUST_PROXY}".`);
    return;
  }
  if (warning) warn(warning);
}
