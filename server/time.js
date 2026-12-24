// Días y horas del panel en hora de Bolivia (UTC−4 fijo, sin horario de verano).
export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;
const OFFSET_MS = 4 * HOUR_MS;

/** Número de día local (días desde 1970-01-01). */
export const dayOf = (ts) => Math.floor((ts - OFFSET_MS) / DAY_MS);
export const hourOf = (ts) => Math.floor((ts - OFFSET_MS) / HOUR_MS) - dayOf(ts) * 24;
/** Instante (ms UTC) en que empieza un día local. */
export const dayStart = (day) => day * DAY_MS + OFFSET_MS;
/** 0 = lunes … 6 = domingo (1970-01-01 fue jueves). */
export const weekdayOf = (day) => (((day + 3) % 7) + 7) % 7;
export const dayToIso = (day) => new Date(day * DAY_MS).toISOString().slice(0, 10);

/** 'AAAA-MM-DD' → número de día, o null si la fecha no existe. */
export function isoToDay(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value ?? ''))) return null;
  const ms = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(ms)) return null;
  const day = ms / DAY_MS;
  return dayToIso(day) === value ? day : null;
}

/** 'AAAA-MM-DD HH:MM' en hora de Bolivia. */
export const localDateTime = (ts) => new Date(ts - OFFSET_MS).toISOString().slice(0, 16).replace('T', ' ');
