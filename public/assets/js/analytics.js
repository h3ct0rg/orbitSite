// Estadística propia y anónima: sin cookies, sin terceros y sin datos de los campos del formulario.
// Mide páginas y secciones vistas, tiempo visible, desplazamiento y clics, y lo envía a /api/evento.
// Es independiente de main.js (se comunican con el evento "orby:track"): si falla, la web no se entera.
import { config } from './config.js';

const ENDPOINT = '/api/evento';
const OPT_OUT_KEY = 'orby-no-contar'; // se activa desde el panel: "No contar mis visitas en este navegador"
const TICK_MS = 1000;
const IDLE_MS = 60_000; // sin interacción durante este tiempo, deja de contar como "mirando"
const FLUSH_MS = [5000, 15_000, 30_000]; // primeros envíos; después, cada 30 s si hay cambios
const MAX_EVENTS = 20;

function optedOut() {
  try {
    return localStorage.getItem(OPT_OUT_KEY) === '1';
  } catch {
    return false;
  }
}

function newId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

function entryData() {
  const params = new URLSearchParams(location.search);
  const utm = {};
  for (const key of ['source', 'medium', 'campaign']) {
    const value = params.get(`utm_${key}`);
    if (value) utm[key] = value.slice(0, 60);
  }
  return {
    ruta: location.pathname.slice(0, 120),
    ref: document.referrer.slice(0, 500),
    utm,
    idioma: navigator.language || '',
    zona: Intl.DateTimeFormat().resolvedOptions().timeZone || '',
    tactil: navigator.maxTouchPoints > 1,
  };
}

/** main.js habla de eventos de la interfaz; aquí se traducen a los cuatro que se guardan. */
function toEvent({ event, ubicacion, campo } = {}) {
  switch (event) {
    case 'cta_click': return { t: 'cta', n: String(ubicacion) };
    case 'form_start': return { t: 'form_inicio' };
    case 'form_submit_success': return { t: 'form_exito' };
    case 'form_validation_error': return { t: 'form_error', n: String(campo) };
    case 'form_service_error': return { t: 'form_error', n: 'servicio' };
    default: return null;
  }
}

function start() {
  let id;
  let events;
  let sections; // sección -> ms acumulados
  let visible;
  let scroll;
  let dirty;
  let flushes;
  let nextFlush;
  let current = ''; // sección que ocupa el centro de la pantalla
  let lastTick = performance.now();
  let lastActivity = lastTick;

  function send(body) {
    if (optedOut()) return;
    try {
      const text = JSON.stringify(body);
      if (navigator.sendBeacon?.(ENDPOINT, text)) return;
      fetch(ENDPOINT, { method: 'POST', body: text, headers: { 'Content-Type': 'application/json' }, keepalive: true }).catch(() => {});
    } catch { /* la estadística nunca debe molestar */ }
  }

  function flush() {
    if (!dirty) return;
    dirty = false;
    send({ id, visible: Math.round(visible), scroll, secciones: Object.fromEntries([...sections].map(([k, ms]) => [k, Math.round(ms)])), eventos: events.splice(0, MAX_EVENTS) });
    if (events.length) dirty = true;
  }

  function newView() {
    id = newId();
    events = [];
    sections = new Map();
    visible = 0;
    scroll = 0;
    dirty = false;
    flushes = 0;
    nextFlush = performance.now() + FLUSH_MS[0];
    send({ id, vista: entryData() });
  }

  function measureScroll() {
    const total = document.documentElement.scrollHeight;
    const pct = total ? Math.min(100, Math.round(((window.scrollY + window.innerHeight) / total) * 100)) : 0;
    if (pct > scroll) scroll = pct;
  }

  function tick() {
    const now = performance.now();
    const delta = Math.min(now - lastTick, TICK_MS * 2); // tras suspender el equipo no se suma el hueco
    lastTick = now;
    if (document.hidden) return;
    if (now - lastActivity < IDLE_MS) {
      visible += delta;
      if (current) sections.set(current, (sections.get(current) ?? 0) + delta);
      measureScroll();
      dirty = true;
    }
    if (now >= nextFlush) {
      flushes += 1;
      nextFlush = now + FLUSH_MS[Math.min(flushes, FLUSH_MS.length - 1)];
      flush();
    }
  }

  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) current = entry.target.id;
        else if (current === entry.target.id) current = '';
      }
    }, { rootMargin: '-49% 0px -50% 0px' });
    document.querySelectorAll('main > section[id]').forEach((section) => observer.observe(section));
  }

  const active = () => { lastActivity = performance.now(); };
  for (const type of ['scroll', 'pointermove', 'pointerdown', 'keydown']) window.addEventListener(type, active, { passive: true });

  document.addEventListener('orby:track', (e) => {
    const event = toEvent(e.detail);
    if (!event) return;
    events.push(event);
    dirty = true;
    nextFlush = Math.min(nextFlush, performance.now() + TICK_MS);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      // Última oportunidad fiable de enviar, también en móviles.
      visible += Math.min(performance.now() - lastTick, TICK_MS);
      flush();
    }
    lastTick = performance.now();
    active();
  });
  window.addEventListener('pagehide', flush);
  // Volver con "atrás" puede restaurar la página de memoria: es una vista nueva.
  window.addEventListener('pageshow', (e) => { if (e.persisted) newView(); });

  newView();
  setInterval(tick, TICK_MS);
}

function init() {
  if (!config.analytics?.enabled || optedOut()) return;
  const idle = window.requestIdleCallback ?? ((fn) => setTimeout(fn, 200));
  const run = () => idle(() => { try { start(); } catch { /* noop */ } }, { timeout: 2000 });
  if (document.prerendering) document.addEventListener('prerenderingchange', run, { once: true });
  else run();
}

init();
