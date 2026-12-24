// Estadística propia y anónima: sin cookies, sin terceros y sin guardar IP ni User-Agent.
import { createHash, randomBytes } from 'node:crypto';
import { transaction } from './db.js';
import { dayOf, hourOf } from './time.js';

export const SECCIONES = ['inicio', 'proyectos', 'servicios', 'proceso', 'nosotros', 'faq', 'contacto'];
export const EVENTOS = ['cta', 'form_inicio', 'form_exito', 'form_error'];

const IDLE_MS = 30 * 60 * 1000; // inactividad que separa dos visitas
const PAGE_LIFE_MS = 12 * 60 * 60 * 1000; // una vista deja de admitir datos pasado este tiempo
const SECTION_SEEN_MS = 1000; // tiempo en pantalla para dar una sección por vista
const CLOCK_SLACK_MS = 5000;
const MAX_VIEWS_PER_VISIT = 300;
const MAX_EVENTS_PER_VIEW = 100;
const DEFAULT_RETENTION_DAYS = 730;

/* ---------- Lectura del User-Agent (solo categorías generales) ---------- */

// "Cubot" es una marca de teléfonos, no un robot.
const BOT_RE = /(?<!cu)bot\b|bot[/;-]|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|facebookexternalhit|whatsapp\/|scrap|monitor|uptime|curl|wget|python|axios|node-fetch|okhttp|java\/|go-http|phantom|puppeteer|playwright|selenium/i;
export const isBot = (ua) => !ua || ua.length < 20 || BOT_RE.test(ua);

const firstMatch = (ua, table, fallback) => table.find(([re]) => re.test(ua))?.[1] ?? fallback;
const BROWSERS = [
  [/Instagram/i, 'Instagram (app)'], [/FBAN|FBAV|FB_IAB/, 'Facebook (app)'], [/TikTok|musical_ly|BytedanceWebview/i, 'TikTok (app)'],
  [/Edg(e|A|iOS)?\//, 'Edge'], [/OPR\/|Opera/, 'Opera'], [/SamsungBrowser/, 'Samsung Internet'],
  [/Firefox|FxiOS/, 'Firefox'], [/Chrome|CriOS|Chromium/, 'Chrome'], [/Safari/, 'Safari'],
];
const SYSTEMS = [
  [/iPhone|iPad|iPod/, 'iOS'], [/Android/, 'Android'], [/Windows/, 'Windows'], [/CrOS/, 'ChromeOS'], [/Mac OS X|Macintosh/, 'macOS'], [/Linux|X11/, 'Linux'],
];

export function parseUserAgent(ua, touch = false) {
  const sistema = firstMatch(ua, SYSTEMS, 'Otro');
  const navegador = firstMatch(ua, BROWSERS, 'Otro');
  // El iPad se presenta como Mac; solo lo delata la pantalla táctil.
  if (/iPad/.test(ua) || (sistema === 'macOS' && touch)) return { dispositivo: 'tablet', navegador, sistema: 'iOS' };
  if (/Tablet/i.test(ua) || (sistema === 'Android' && !/Mobi/i.test(ua))) return { dispositivo: 'tablet', navegador, sistema };
  if (/Mobi|iPhone|iPod/i.test(ua)) return { dispositivo: 'movil', navegador, sistema };
  return { dispositivo: 'computadora', navegador, sistema };
}

/* ---------- Validación de lo que envía el navegador ---------- */

const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const matching = (value, re) => (typeof value === 'string' && re.test(value) ? value : '');
const clampInt = (value, max) => (Number.isFinite(value) ? Math.min(max, Math.max(0, Math.round(value))) : 0);
const campaignText = (value) =>
  (typeof value === 'string' ? value.replace(/\p{C}+/gu, ' ').trim().slice(0, 60) : '');

export function normalizePath(value) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.length > 120) return '';
  const clean = value.split(/[?#]/)[0].replace(/\/index(\.html)?$/, '/').replace(/(.)\/$/, '$1').replace(/\.html$/, '');
  return clean || '/';
}

/** Solo el dominio de procedencia; vacío si es directa o viene del propio sitio. */
export function referrerHost(value, ownHost = '') {
  if (typeof value !== 'string' || !value || value.length > 2000) return '';
  try {
    const url = new URL(value);
    if (url.protocol === 'android-app:') return url.hostname.toLowerCase().slice(0, 100);
    if (!/^https?:$/.test(url.protocol)) return '';
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    return host === ownHost.toLowerCase().replace(/^www\./, '') ? '' : host.slice(0, 100);
  } catch {
    return '';
  }
}

export function retentionDays(env = {}) {
  const n = Number(env.ANALYTICS_RETENTION_DAYS);
  return Number.isInteger(n) && n >= 1 ? n : DEFAULT_RETENTION_DAYS;
}

/**
 * @param {object} opts
 * @param {string[]} opts.paths  páginas reales del sitio; cualquier otra ruta se descarta
 */
export function createAnalytics({ db, paths, retention = DEFAULT_RETENTION_DAYS }) {
  const allowedPaths = new Set(paths);
  const q = {
    salt: db.prepare('SELECT sal FROM analytics_salt WHERE dia = ?'),
    addSalt: db.prepare('INSERT INTO analytics_salt (dia, sal) VALUES (?, ?)'),
    dropSalts: db.prepare('DELETE FROM analytics_salt WHERE dia <> ?'),
    lastVisit: db.prepare('SELECT id, ultima, vistas FROM visits WHERE visitante = ? ORDER BY ultima DESC LIMIT 1'),
    addVisit: db.prepare(`INSERT INTO visits (visitante, primera, dia, hora, inicio, ultima, procedencia, utm_source, utm_medium,
      utm_campaign, dispositivo, navegador, sistema, idioma, zona) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    touchVisit: db.prepare('UPDATE visits SET ultima = MAX(ultima, ?), vistas = vistas + ? WHERE id = ?'),
    addView: db.prepare('INSERT INTO pageviews (clave, visita, en, dia, hora, ruta) VALUES (?, ?, ?, ?, ?, ?)'),
    view: db.prepare('SELECT id, visita, en, dia, eventos FROM pageviews WHERE clave = ?'),
    updateView: db.prepare('UPDATE pageviews SET visible_ms = MAX(visible_ms, ?), scroll = MAX(scroll, ?), eventos = eventos + ? WHERE id = ?'),
    addEvent: db.prepare('INSERT INTO events (vista, en, dia, tipo, nombre) VALUES (?, ?, ?, ?, ?)'),
    section: db.prepare('SELECT ms FROM section_views WHERE vista = ? AND seccion = ?'),
    setSection: db.prepare('INSERT INTO section_views (vista, seccion, ms) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET ms = excluded.ms'),
    addDaily: db.prepare(`INSERT INTO section_daily (dia, seccion, vistas, ms) VALUES (?, ?, ?, ?)
      ON CONFLICT DO UPDATE SET vistas = vistas + excluded.vistas, ms = ms + excluded.ms`),
    // El embudo se anota en la visita para no tener que cruzar tablas al consultarlo.
    funnel: db.prepare(`UPDATE visits SET vio_proyectos = MAX(vio_proyectos, ?), vio_contacto = MAX(vio_contacto, ?),
      inicio_form = MAX(inicio_form, ?), envio_form = MAX(envio_form, ?) WHERE id = ?`),
  };

  /** Sal aleatoria de hoy. Al cambiar de día se borra la anterior: sin ella el hash es irreversible. */
  function saltFor(day) {
    const found = q.salt.get(day);
    if (found) return found.sal;
    const sal = randomBytes(32);
    q.dropSalts.run(day);
    q.addSalt.run(day, sal);
    return sal;
  }

  function registerView(key, vista, { ip, ua, host, now }) {
    const ruta = normalizePath(vista.ruta);
    if (!allowedPaths.has(ruta) || q.view.get(key)) return;
    const day = dayOf(now);
    const hour = hourOf(now);
    const visitor = createHash('sha256').update(saltFor(day)).update(`${ip}\0${ua}`).digest().subarray(0, 16);
    const last = q.lastVisit.get(visitor);

    let visit;
    if (last && now - last.ultima < IDLE_MS) {
      if (last.vistas >= MAX_VIEWS_PER_VISIT) return;
      visit = last.id;
    } else {
      const utm = isObject(vista.utm) ? vista.utm : {};
      const { dispositivo, navegador, sistema } = parseUserAgent(ua, vista.tactil === true);
      visit = q.addVisit.run(
        visitor, last ? 0 : 1, day, hour, now, now,
        referrerHost(vista.ref, host), campaignText(utm.source), campaignText(utm.medium), campaignText(utm.campaign),
        dispositivo, navegador, sistema,
        matching(vista.idioma, /^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,2}$/),
        matching(vista.zona, /^(?=.{1,40}$)[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/),
      ).lastInsertRowid;
    }
    q.touchVisit.run(now, 1, visit);
    q.addView.run(key, visit, now, day, hour, ruta);
  }

  function registerActivity(key, payload, now) {
    const view = q.view.get(key);
    if (!view || now - view.en > PAGE_LIFE_MS) return; // vista inexistente o demasiado antigua
    const elapsed = now - view.en + CLOCK_SLACK_MS; // nadie puede haber mirado más tiempo del transcurrido
    const seen = { proyectos: 0, contacto: 0, empezo: 0, envio: 0 };

    const sections = isObject(payload.secciones) ? payload.secciones : {};
    for (const name of SECCIONES) {
      const ms = Object.hasOwn(sections, name) ? clampInt(sections[name], elapsed) : 0;
      if (ms < SECTION_SEEN_MS) continue;
      const previous = q.section.get(view.id, name)?.ms ?? 0;
      if (ms > previous) {
        q.setSection.run(view.id, name, ms);
        q.addDaily.run(view.dia, name, previous ? 0 : 1, ms - previous);
      }
      if (name === 'proyectos' || name === 'contacto') seen[name] = 1;
    }

    const events = Array.isArray(payload.eventos) ? payload.eventos : [];
    let added = 0;
    for (const event of events) {
      if (view.eventos + added >= MAX_EVENTS_PER_VIEW) break;
      if (!isObject(event) || !EVENTOS.includes(event.t)) continue;
      const name = matching(event.n, /^[a-z0-9-]{1,40}$/);
      if (event.t === 'cta' && !name) continue;
      q.addEvent.run(view.id, now, dayOf(now), event.t, name);
      added += 1;
      if (event.t === 'form_inicio') seen.contacto = seen.empezo = 1;
      if (event.t === 'form_exito') seen.contacto = seen.empezo = seen.envio = 1;
    }

    q.updateView.run(clampInt(payload.visible, elapsed), clampInt(payload.scroll, 100), added, view.id);
    q.touchVisit.run(now, 0, view.visita);
    if (seen.proyectos || seen.contacto) {
      q.funnel.run(seen.proyectos, seen.contacto, seen.empezo, seen.envio, view.visita);
    }
  }

  return {
    /**
     * Registra un envío del navegador. Devuelve false solo si el formato no es válido;
     * lo que no corresponde (robots, vistas desconocidas) se ignora en silencio.
     */
    record(payload, { ip, ua = '', host = '', now = Date.now() }) {
      if (!isObject(payload) || !/^[0-9a-f]{32}$/.test(payload.id)) return false;
      if (isBot(ua)) return true;
      transaction(db, () => {
        if (isObject(payload.vista)) registerView(payload.id, payload.vista, { ip, ua, host, now });
        registerActivity(payload.id, payload, now);
      });
      return true;
    },
    /** Rota la sal y borra el tráfico antiguo. Las consultas no se tocan nunca. */
    maintain(now = Date.now()) {
      const today = dayOf(now);
      const oldest = today - retention;
      transaction(db, () => {
        q.dropSalts.run(today);
        db.prepare('DELETE FROM section_views WHERE vista <= (SELECT MAX(id) FROM pageviews WHERE dia < ?)').run(today - 1);
        db.prepare('DELETE FROM visits WHERE dia < ?').run(oldest);
        db.prepare('DELETE FROM section_daily WHERE dia < ?').run(oldest);
      });
    },
  };
}
