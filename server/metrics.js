// Métricas del panel. Todo se calcula con SQL sobre columnas indexadas por día.
import { DAY_MS, dayOf, dayStart, dayToIso, isoToDay, weekdayOf } from './time.js';

const PRESETS = { hoy: 1, 7: 7, 30: 30, 90: 90, 365: 365 };
const MAX_RANGE_DAYS = 731;
const DAILY_LIMIT_DAYS = 92; // por encima, la evolución se agrupa por mes
const TOP = 10;

/** Interpreta ?rango= o ?desde=&hasta=. Devuelve null si no es válido. */
export function parseRange(query = {}, now = Date.now()) {
  const today = dayOf(now);
  if (query.desde || query.hasta) {
    const desde = isoToDay(query.desde);
    const hasta = isoToDay(query.hasta);
    if (desde === null || hasta === null || desde > hasta || desde > today || hasta - desde >= MAX_RANGE_DAYS) return null;
    return { desde, hasta: Math.min(hasta, today) };
  }
  const key = String(query.rango ?? '30');
  if (!Object.hasOwn(PRESETS, key)) return null;
  return { desde: today - PRESETS[key] + 1, hasta: today };
}

/* ---------- Procedencia legible ---------- */

const SOURCES = [
  [/(^|\.)google\.|googlequicksearchbox/, 'Google'], [/(^|\.)bing\.com$/, 'Bing'], [/duckduckgo/, 'DuckDuckGo'], [/(^|\.)yahoo\./, 'Yahoo'],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$|facebook\.katana/, 'Facebook'], [/(^|\.)instagram\.com$/, 'Instagram'],
  [/(^|\.)(whatsapp\.com|wa\.me)$|com\.whatsapp/, 'WhatsApp'], [/(^|\.)tiktok\.com$/, 'TikTok'], [/(^|\.)(linkedin\.com|lnkd\.in)$/, 'LinkedIn'],
  [/(^|\.)(t\.co|twitter\.com|x\.com)$/, 'X (Twitter)'], [/(^|\.)(youtube\.com|youtu\.be)$/, 'YouTube'], [/(^|\.)(chatgpt\.com|openai\.com)$/, 'ChatGPT'],
];
const SOURCE_NAMES = {
  google: 'Google', bing: 'Bing', facebook: 'Facebook', fb: 'Facebook', instagram: 'Instagram', ig: 'Instagram', whatsapp: 'WhatsApp',
  tiktok: 'TikTok', linkedin: 'LinkedIn', twitter: 'X (Twitter)', x: 'X (Twitter)', youtube: 'YouTube',
};

export function sourceName(host, utmSource) {
  if (host) return SOURCES.find(([re]) => re.test(host))?.[1] ?? host;
  if (utmSource) return SOURCE_NAMES[utmSource.toLowerCase()] ?? utmSource;
  return 'Directo';
}

/* ---------- Consultas ---------- */

export function createMetrics(db) {
  const q = {
    views: db.prepare('SELECT COUNT(*) AS vistas FROM pageviews WHERE dia BETWEEN ? AND ? AND en <= ?'),
    visits: db.prepare('SELECT COUNT(*) AS visitas, COALESCE(SUM(primera), 0) AS visitantes FROM visits WHERE dia BETWEEN ? AND ? AND inicio <= ?'),
    time: db.prepare('SELECT COALESCE(SUM(visible_ms), 0) AS ms FROM pageviews WHERE dia BETWEEN ? AND ? AND en <= ?'),
    contacts: db.prepare('SELECT COUNT(*) AS n FROM contacts WHERE creada_en >= ? AND creada_en < ?'),
    contactTimes: db.prepare('SELECT creada_en FROM contacts WHERE creada_en >= ? AND creada_en < ?'),
    viewSlots: db.prepare('SELECT dia, hora, COUNT(*) AS n FROM pageviews WHERE dia BETWEEN ? AND ? GROUP BY dia, hora'),
    visitorSlots: db.prepare('SELECT dia, hora, SUM(primera) AS n FROM visits WHERE dia BETWEEN ? AND ? GROUP BY dia, hora'),
    pages: db.prepare(`SELECT ruta, COUNT(*) AS vistas, AVG(visible_ms) AS ms, AVG(scroll) AS scroll FROM pageviews
      WHERE dia BETWEEN ? AND ? GROUP BY ruta ORDER BY vistas DESC LIMIT ${TOP}`),
    sections: db.prepare('SELECT seccion, SUM(vistas) AS vistas, SUM(ms) / SUM(vistas) AS ms FROM section_daily WHERE dia BETWEEN ? AND ? GROUP BY seccion ORDER BY vistas DESC'),
    clicks: db.prepare("SELECT nombre, COUNT(*) AS n FROM events WHERE dia BETWEEN ? AND ? AND tipo = 'cta' GROUP BY nombre ORDER BY n DESC LIMIT 60"),
    funnel: db.prepare(`SELECT COUNT(*) AS visitas, COALESCE(SUM(vio_proyectos), 0) AS proyectos, COALESCE(SUM(vio_contacto), 0) AS contacto,
      COALESCE(SUM(inicio_form), 0) AS formulario, COALESCE(SUM(envio_form), 0) AS envio FROM visits WHERE dia BETWEEN ? AND ?`),
    sources: db.prepare('SELECT procedencia, utm_source, COUNT(*) AS n FROM visits WHERE dia BETWEEN ? AND ? GROUP BY procedencia, utm_source'),
    devices: db.prepare('SELECT dispositivo, navegador, sistema, COUNT(*) AS n FROM visits WHERE dia BETWEEN ? AND ? GROUP BY dispositivo, navegador, sistema'),
    zones: db.prepare(`SELECT zona AS nombre, COUNT(*) AS n FROM visits WHERE dia BETWEEN ? AND ? GROUP BY zona ORDER BY n DESC LIMIT ${TOP}`),
    campaigns: db.prepare(`SELECT utm_source AS fuente, utm_medium AS medio, utm_campaign AS campana, COUNT(*) AS visitas, SUM(envio_form) AS envios
      FROM visits WHERE dia BETWEEN ? AND ? AND (utm_source <> '' OR utm_campaign <> '')
      GROUP BY utm_source, utm_medium, utm_campaign ORDER BY visitas DESC LIMIT ${TOP}`),
  };

  function kpis(desde, hasta, until) {
    const { vistas } = q.views.get(desde, hasta, until);
    const { visitas, visitantes } = q.visits.get(desde, hasta, until);
    const consultas = q.contacts.get(dayStart(desde), Math.min(dayStart(hasta + 1), until + 1)).n;
    return {
      vistas,
      visitas,
      visitantes,
      tiempoMedioMs: visitas ? Math.round(q.time.get(desde, hasta, until).ms / visitas) : 0,
      consultas,
      conversion: visitantes ? consultas / visitantes : null,
    };
  }

  /** Suma filas { nombre → n } y devuelve las mayores; el resto se agrupa en "Otros". */
  function ranking(rows, nameOf, limit = TOP) {
    const totals = new Map();
    for (const row of rows) totals.set(nameOf(row), (totals.get(nameOf(row)) ?? 0) + row.n);
    const sorted = [...totals].map(([nombre, n]) => ({ nombre, n })).sort((a, b) => b.n - a.n || a.nombre.localeCompare(b.nombre));
    if (sorted.length <= limit) return sorted;
    return [...sorted.slice(0, limit - 1), { nombre: 'Otros', n: sorted.slice(limit - 1).reduce((sum, r) => sum + r.n, 0) }];
  }

  function timeline(desde, hasta, viewSlots, visitorSlots) {
    const days = hasta - desde + 1;
    const unidad = days === 1 ? 'hora' : days <= DAILY_LIMIT_DAYS ? 'dia' : 'mes';
    const keyOf = {
      hora: (dia, hora) => `${String(hora).padStart(2, '0')}:00`,
      dia: (dia) => dayToIso(dia),
      mes: (dia) => dayToIso(dia).slice(0, 7),
    }[unidad];
    const points = new Map();
    const add = (key) => points.has(key) || points.set(key, { clave: key, vistas: 0, visitantes: 0, consultas: 0 });
    if (unidad === 'hora') for (let h = 0; h < 24; h += 1) add(keyOf(desde, h));
    else for (let d = desde; d <= hasta; d += 1) add(keyOf(d));
    for (const r of viewSlots) points.get(keyOf(r.dia, r.hora)).vistas += r.n;
    for (const r of visitorSlots) points.get(keyOf(r.dia, r.hora)).visitantes += r.n;
    for (const { creada_en: ts } of q.contactTimes.all(dayStart(desde), dayStart(hasta + 1))) {
      const dia = dayOf(ts);
      points.get(keyOf(dia, Math.floor((ts - dayStart(dia)) / 3_600_000))).consultas += 1;
    }
    return { unidad, puntos: [...points.values()] };
  }

  /** Todo lo que pinta el resumen para un rango de días. */
  return function dashboard({ desde, hasta }, now = Date.now()) {
    const days = hasta - desde + 1;
    // Si el rango incluye hoy, el periodo anterior se corta a la misma hora: comparación justa.
    const until = Math.min(now, dayStart(hasta + 1) - 1);
    const range = [desde, hasta];

    const viewSlots = q.viewSlots.all(...range);
    const heat = Array.from({ length: 7 }, () => new Array(24).fill(0));
    for (const r of viewSlots) heat[weekdayOf(r.dia)][r.hora] += r.n;

    const devices = q.devices.all(...range);
    const clicks = q.clicks.all(...range);
    const isProject = (c) => c.nombre.startsWith('proyecto-');

    return {
      rango: { desde: dayToIso(desde), hasta: dayToIso(hasta), dias: days, anteriorDesde: dayToIso(desde - days), anteriorHasta: dayToIso(desde - 1), parcial: hasta === dayOf(now) },
      kpis: kpis(desde, hasta, until),
      anterior: kpis(desde - days, desde - 1, until - days * DAY_MS),
      evolucion: timeline(desde, hasta, viewSlots, q.visitorSlots.all(...range)),
      secciones: q.sections.all(...range),
      proyectos: clicks.filter(isProject).slice(0, TOP).map((c) => ({ nombre: c.nombre.slice('proyecto-'.length), n: c.n })),
      botones: clicks.filter((c) => !isProject(c)).slice(0, TOP),
      procedencia: ranking(q.sources.all(...range), (r) => sourceName(r.procedencia, r.utm_source), 8),
      dispositivos: ranking(devices, (r) => r.dispositivo),
      navegadores: ranking(devices, (r) => r.navegador, 6),
      sistemas: ranking(devices, (r) => r.sistema, 6),
      calor: heat,
      embudo: q.funnel.get(...range),
      paginas: q.pages.all(...range).map((p) => ({ ...p, ms: Math.round(p.ms), scroll: Math.round(p.scroll) })),
      zonas: q.zones.all(...range),
      campanas: q.campaigns.all(...range),
    };
  };
}
