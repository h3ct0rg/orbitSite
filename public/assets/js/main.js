import { config } from './config.js';
import { FIELDS, validateField } from './validation.js';

const root = document.documentElement;
root.classList.remove('no-js');
root.classList.add('js');

const $ = (sel, ctx = document) => ctx.querySelector(sel);
const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const desktop = window.matchMedia('(min-width: 1024px)');
const hasIO = 'IntersectionObserver' in window;

/* ---------- Analítica opcional (nunca contenido de campos) ---------- */
function track(event, props = {}) {
  if (!config.analytics?.enabled) return;
  try {
    (window.dataLayer = window.dataLayer || []).push({ event, ...props });
  } catch { /* noop */ }
}

/* ---------- Año del footer ---------- */
const year = $('#year');
if (year) year.textContent = String(new Date().getFullYear());

/* ---------- Header con fondo al hacer scroll ---------- */
const header = $('.site-header');
let ticking = false;
function onScroll() {
  if (ticking) return;
  ticking = true;
  requestAnimationFrame(() => {
    header.classList.toggle('is-scrolled', window.scrollY > 8);
    ticking = false;
  });
}
window.addEventListener('scroll', onScroll, { passive: true });
onScroll();

/* ---------- Menú móvil ---------- */
const toggle = $('.menu-toggle');
const nav = $('#menu-movil');

function isMenuOpen() {
  return toggle.getAttribute('aria-expanded') === 'true';
}
function openMenu() {
  toggle.setAttribute('aria-expanded', 'true');
  toggle.setAttribute('aria-label', 'Cerrar menú');
  nav.classList.add('is-open');
  header.classList.add('menu-open');
  document.body.style.overflow = 'hidden';
  const first = $('a', nav);
  // Espera a que el panel sea visible para poder enfocarlo.
  requestAnimationFrame(() => first && first.focus());
}
function closeMenu({ returnFocus = false } = {}) {
  if (!isMenuOpen()) return;
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-label', 'Abrir menú');
  nav.classList.remove('is-open');
  header.classList.remove('menu-open');
  document.body.style.overflow = '';
  if (returnFocus) toggle.focus();
}

toggle.addEventListener('click', () => (isMenuOpen() ? closeMenu() : openMenu()));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && isMenuOpen()) {
    e.preventDefault();
    closeMenu({ returnFocus: true });
  }
});
nav.addEventListener('click', (e) => {
  if (e.target.closest('a') && !desktop.matches) closeMenu();
});
document.addEventListener('click', (e) => {
  if (isMenuOpen() && !nav.contains(e.target) && !toggle.contains(e.target)) closeMenu();
});
nav.addEventListener('focusout', (e) => {
  if (!isMenuOpen()) return;
  const next = e.relatedTarget;
  if (next && !nav.contains(next) && next !== toggle) closeMenu();
});
desktop.addEventListener('change', (e) => {
  if (e.matches) closeMenu();
});

/* ---------- Sección activa en la navegación ---------- */
const navLinks = $$('.nav-list a');
if (hasIO) {
  const byId = new Map(navLinks.map((a) => [a.getAttribute('href').slice(1), a]));
  const spy = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        navLinks.forEach((a) => a.removeAttribute('aria-current'));
        byId.get(entry.target.id)?.setAttribute('aria-current', 'location');
      }
    },
    { rootMargin: '-45% 0px -50% 0px' },
  );
  byId.forEach((_, id) => {
    const section = document.getElementById(id);
    if (section) spy.observe(section);
  });
}

/* ---------- Reveal on scroll ---------- */
if (hasIO && !reducedMotion.matches) {
  root.classList.add('js-reveal');
  const reveal = new IntersectionObserver(
    (entries, obs) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          obs.unobserve(entry.target);
        }
      }
    },
    { threshold: 0.15, rootMargin: '0px 0px -10% 0px' },
  );
  $$('[data-reveal]').forEach((el) => reveal.observe(el));
}

/* ---------- Marquesina "lo que construimos": botón de pausa ---------- */
const ticker = $('.ticker');
const tickerToggle = $('.ticker-toggle');
if (ticker && tickerToggle && !reducedMotion.matches) {
  tickerToggle.hidden = false;
  tickerToggle.addEventListener('click', () => {
    const paused = ticker.classList.toggle('is-paused');
    tickerToggle.setAttribute('aria-pressed', String(paused));
  });
}

/* ---------- Hero: las capturas siguen levemente al puntero (solo ratón, sin reduced-motion) ---------- */
const stage = $('.hero-stage');
const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
if (stage && finePointer.matches && !reducedMotion.matches) {
  const hero = stage.closest('.hero');
  const clamp = (n) => Math.max(-1, Math.min(1, n));
  let frame = 0;
  const setTilt = (x, y) => {
    stage.style.setProperty('--mx', x.toFixed(3));
    stage.style.setProperty('--my', y.toFixed(3));
  };
  hero.addEventListener('pointermove', (e) => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const r = stage.getBoundingClientRect();
      setTilt(
        clamp((e.clientX - (r.left + r.width / 2)) / (window.innerWidth / 2)),
        clamp((e.clientY - (r.top + r.height / 2)) / (window.innerHeight / 2)),
      );
    });
  });
  hero.addEventListener('pointerleave', () => setTilt(0, 0));
}

/* ---------- Orbit: pausa fuera de pantalla o con la pestaña oculta ---------- */
const orbits = $$('.orbit');
const orbitVisible = new Map(orbits.map((o) => [o, true]));
function syncOrbitPause() {
  orbits.forEach((o) => o.classList.toggle('is-offscreen', document.hidden || !orbitVisible.get(o)));
}
if (hasIO) {
  const orbitObs = new IntersectionObserver((entries) => {
    entries.forEach((e) => orbitVisible.set(e.target, e.isIntersecting));
    syncOrbitPause();
  });
  orbits.forEach((o) => orbitObs.observe(o));
}
document.addEventListener('visibilitychange', syncOrbitPause);
const contactOrbit = $('.orbit--contact');
function setOrbit(state) {
  if (contactOrbit) contactOrbit.dataset.state = state;
}

/* ---------- Canales opcionales (config.js) ---------- */
const CHANNEL_DEFS = [
  { key: 'email', label: 'Correo', name: 'correo', href: (v) => `mailto:${v}`, text: (v) => v },
  { key: 'phone', label: 'Teléfono', name: 'teléfono', href: (v) => `tel:${v.replace(/[^\d+]/g, '')}`, text: (v) => v },
  { key: 'whatsapp', label: 'WhatsApp', name: 'WhatsApp', href: (v) => `https://wa.me/${v.replace(/\D/g, '')}`, text: () => 'WhatsApp', external: true },
  { key: 'linkedin', label: 'LinkedIn', href: (v) => v, text: () => 'LinkedIn', external: true, url: true },
  { key: 'instagram', label: 'Instagram', href: (v) => v, text: () => 'Instagram', external: true, url: true },
  { key: 'facebook', label: 'Facebook', href: (v) => v, text: () => 'Facebook', external: true, url: true },
  { key: 'x', label: 'X', href: (v) => v, text: () => 'X', external: true, url: true },
];
const channels = CHANNEL_DEFS.filter((def) => {
  const value = String(config.channels?.[def.key] ?? '').trim();
  if (!value) return false;
  if (def.url && !/^https:\/\//i.test(value)) return false;
  def.value = value;
  return true;
});

function channelLink(def) {
  const a = document.createElement('a');
  a.href = def.href(def.value);
  a.textContent = def.key === 'email' || def.key === 'phone' ? `${def.label}: ${def.text(def.value)}` : def.text(def.value);
  if (def.external) {
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    const sr = document.createElement('span');
    sr.className = 'sr-only';
    sr.textContent = ' (se abre en una pestaña nueva)';
    a.append(sr);
  }
  a.addEventListener('click', () => track('cta_click', { ubicacion: `canal-${def.key}` }));
  return a;
}

if (channels.length) {
  const contactSlot = $('[data-channels="contacto"]');
  if (contactSlot) {
    const box = document.createElement('div');
    box.className = 'channels';
    const h3 = document.createElement('h3');
    h3.textContent = 'Otros canales';
    const ul = document.createElement('ul');
    channels.forEach((def) => {
      const li = document.createElement('li');
      li.append(channelLink(def));
      ul.append(li);
    });
    box.append(h3, ul);
    contactSlot.append(box);
  }
  const footerList = $('[data-channels="footer"]');
  if (footerList) {
    channels.forEach((def) => {
      const li = document.createElement('li');
      li.append(channelLink(def));
      footerList.append(li);
    });
  }
}
const altChannel = channels.find((c) => ['email', 'whatsapp', 'phone'].includes(c.key));

/* ---------- CTAs ---------- */
$$('[data-cta]').forEach((el) => el.addEventListener('click', () => track('cta_click', { ubicacion: el.dataset.cta })));

/* ---------- Formulario de contacto ---------- */
const form = $('#contact-form');
if (form) initForm(form);

function initForm(form) {
  const el = Object.fromEntries(FIELDS.map((name) => [name, form.elements[name]]));
  const statusEl = $('#form-status');
  const alertEl = $('#form-alert');
  const submitBtn = $('#submit-btn');
  const submitLabel = $('.btn-label', submitBtn);
  const successPanel = $('#form-success');
  const successTitle = $('#success-title');
  const successText = $('#success-text');
  const counter = $('#mensaje-counter');
  const remaining = $('#mensaje-remaining');
  const MAX = Number(el.mensaje.getAttribute('maxlength')) || 2000;

  let attempted = false;
  let started = false;
  let busy = false;
  const touched = new Set();
  const invalid = new Set();

  const value = (name) => (name === 'consentimiento' ? el[name].checked : el[name].value);

  function alertIcon(size = 16) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const use = document.createElementNS(ns, 'use');
    use.setAttribute('href', '#i-alert');
    svg.append(use);
    return svg;
  }

  function setFieldError(name, message) {
    const input = el[name];
    const err = $(`#err-${name}`);
    if (!input || !err) return;
    if (message) {
      const span = document.createElement('span');
      span.textContent = message;
      err.replaceChildren(alertIcon(), span);
      err.hidden = false;
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', `err-${name}`);
      invalid.add(name);
    } else {
      err.replaceChildren();
      err.hidden = true;
      input.removeAttribute('aria-invalid');
      input.removeAttribute('aria-describedby');
      invalid.delete(name);
    }
  }

  function checkField(name) {
    const msg = validateField(name, value(name));
    setFieldError(name, msg);
    return msg;
  }

  function setStatus(text, isError = false) {
    statusEl.textContent = text;
    statusEl.classList.toggle('is-error', isError);
  }

  function showErrors(errors) {
    const names = FIELDS.filter((n) => errors[n]);
    FIELDS.forEach((n) => setFieldError(n, errors[n] || ''));
    const n = names.length;
    setStatus(`Revisa los campos marcados: hay ${n} ${n === 1 ? 'error' : 'errores'}.`, true);
    names.forEach((name) => track('form_validation_error', { campo: name }));
    if (names[0]) el[names[0]].focus();
  }

  function updateCounter() {
    const len = el.mensaje.value.length;
    counter.textContent = `${len} / ${MAX}`;
    remaining.textContent = len > MAX - 100 ? `Te quedan ${Math.max(0, MAX - len)} caracteres` : '';
  }

  // Validación en vivo
  FIELDS.forEach((name) => {
    const input = el[name];
    const onChange = () => {
      if (!started) {
        started = true;
        track('form_start');
      }
      touched.add(name);
      if (attempted && invalid.has(name)) checkField(name);
      if (name === 'mensaje') updateCounter();
    };
    input.addEventListener('input', onChange);
    if (input.tagName === 'SELECT' || input.type === 'checkbox') input.addEventListener('change', onChange);
    input.addEventListener('blur', () => {
      if (touched.has(name)) checkField(name);
    });
  });
  updateCounter();

  // Bloqueo de selects/checkbox durante el envío (aria-disabled no impide la interacción por sí mismo)
  form.addEventListener('keydown', (e) => {
    if (busy && e.target.matches('select, input[type="checkbox"]') && e.key !== 'Tab') e.preventDefault();
  });
  form.addEventListener('click', (e) => {
    if (busy && e.target.matches('input[type="checkbox"], label')) e.preventDefault();
  });

  function setBusy(on) {
    busy = on;
    form.setAttribute('aria-busy', String(on));
    submitBtn.disabled = on;
    $$('input:not([type="checkbox"]), textarea', form).forEach((i) => {
      if (i.name !== 'website') i.readOnly = on;
    });
    $$('select, input[type="checkbox"]', form).forEach((i) => {
      if (on) i.setAttribute('aria-disabled', 'true');
      else i.removeAttribute('aria-disabled');
    });
  }

  function showServiceError(kind) {
    const title = kind === 429 ? 'Has enviado varias consultas seguidas.' : 'No pudimos enviar tu consulta.';
    const text =
      kind === 429
        ? 'Espera unos minutos y vuelve a intentarlo. Tus datos siguen aquí.'
        : 'Puede ser un problema de conexión o del servicio. Tus datos siguen aquí: inténtalo de nuevo en unos segundos.';
    const wrap = document.createElement('div');
    const strong = document.createElement('strong');
    strong.textContent = title;
    const p = document.createElement('p');
    p.textContent = text;
    wrap.append(strong, p);
    if (altChannel) {
      const p2 = document.createElement('p');
      p2.append('También puedes escribirnos por ');
      const a = document.createElement('a');
      a.className = 'text-link';
      a.href = altChannel.href(altChannel.value);
      a.textContent = altChannel.name;
      if (altChannel.external) {
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
      }
      p2.append(a, '.');
      wrap.append(p2);
    }
    alertEl.replaceChildren(alertIcon(20), wrap);
    submitLabel.textContent = 'Intentar de nuevo';
    setStatus('');
    setOrbit('error');
  }

  async function send(payload) {
    setBusy(true);
    alertEl.replaceChildren();
    submitLabel.textContent = 'Enviando…';
    setStatus('Enviando tu consulta…');
    setOrbit('sending');

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), config.requestTimeoutMs || 15000);
    let res;
    let json = null;
    try {
      res = await fetch(form.getAttribute('action') || '/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(payload),
        signal: ctrl.signal,
      });
      json = await res.json().catch(() => null);
    } catch {
      res = null;
    } finally {
      clearTimeout(timer);
    }

    setBusy(false);

    if (res && res.ok && json && json.ok === true) {
      track('form_submit_success');
      showSuccess(payload);
      return;
    }
    if (res && res.status === 400 && json && json.errors && Object.keys(json.errors).length) {
      submitLabel.textContent = 'Enviar consulta';
      setOrbit('idle');
      showErrors(json.errors);
      return;
    }
    const code = res ? res.status : 0;
    track('form_service_error', { codigo: code || 'red' });
    showServiceError(code === 429 ? 429 : code);
    submitBtn.focus();
  }

  function showSuccess(payload) {
    successTitle.textContent = `¡Gracias, ${payload.nombre}! Recibimos tu consulta.`;
    successText.textContent = `Te escribiremos a ${payload.email} para coordinar el siguiente paso. Si necesitas agregar algo, puedes enviarnos otra consulta.`;
    setStatus('');
    form.hidden = true;
    successPanel.hidden = false;
    setOrbit('success');
    successTitle.focus();
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (busy) return;
    attempted = true;
    alertEl.replaceChildren();

    const errors = {};
    FIELDS.forEach((name) => {
      const msg = validateField(name, value(name));
      if (msg) errors[name] = msg;
    });
    if (Object.keys(errors).length) {
      submitLabel.textContent = 'Enviar consulta';
      setOrbit('idle');
      showErrors(errors);
      return;
    }
    FIELDS.forEach((n) => setFieldError(n, ''));
    setStatus('');

    const payload = {
      nombre: el.nombre.value.trim(),
      email: el.email.value.trim(),
      empresa: el.empresa.value.trim(),
      tipo: el.tipo.value,
      presupuesto: el.presupuesto.value,
      plazo: el.plazo.value,
      mensaje: el.mensaje.value.trim(),
      consentimiento: el.consentimiento.checked,
      website: form.elements.website.value,
    };
    send(payload);
  });

  $('#reset-btn').addEventListener('click', () => {
    form.reset();
    FIELDS.forEach((n) => setFieldError(n, ''));
    attempted = false;
    touched.clear();
    submitLabel.textContent = 'Enviar consulta';
    alertEl.replaceChildren();
    setStatus('');
    updateCounter();
    successPanel.hidden = true;
    form.hidden = false;
    setOrbit('idle');
    el.nombre.focus();
  });

  // CTA de tarjetas de servicio: preselecciona el tipo y enfoca Nombre.
  $$('a[data-tipo]').forEach((link) => {
    link.addEventListener('click', (e) => {
      const tipo = link.dataset.tipo;
      track('cta_click', { ubicacion: `servicio-${tipo}` });
      if (!form.hidden && [...el.tipo.options].some((o) => o.value === tipo)) {
        e.preventDefault();
        closeMenu();
        el.tipo.value = tipo;
        touched.add('tipo');
        if (invalid.has('tipo')) checkField('tipo');
        history.pushState(null, '', '#contacto');
        el.nombre.scrollIntoView({ block: 'center', behavior: reducedMotion.matches ? 'auto' : 'smooth' });
        el.nombre.focus({ preventScroll: true });
      }
    });
  });
}
