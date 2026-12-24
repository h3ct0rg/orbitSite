// Arranque del panel: navegación por pestañas (#resumen, #consultas/12, #ajustes) y avisos generales.
import { api } from './api.js';
import { initAjustes, loadAjustes } from './ajustes.js';
import { initConsultas, showConsultas, showFailedOnly } from './consultas.js';
import { initDashboard, loadDashboard } from './dashboard.js';
import { $, $$, toast } from './dom.js';
import { num, plural } from './labels.js';

const TITLES = { resumen: 'Resumen', consultas: 'Consultas', ajustes: 'Ajustes' };

async function refreshStatus() {
  try {
    const s = await api('/estado');
    $('#account').textContent = s.usuario;
    $('#nav-badge').hidden = !s.nuevas;
    $('#nav-badge-count').textContent = num(s.nuevas);
    $('#notice-password').hidden = !s.claveInicial;
    $('#notice-mail').hidden = !s.fallidos;
    $('#notice-mail-text').textContent = s.fallidos === 1
      ? 'Hay 1 consulta que no te llegó por correo.'
      : `Hay ${num(s.fallidos)} consultas que no te llegaron por correo.`;
    $('#retention').textContent = plural(s.retencionDias, 'día', 'días');
  } catch { /* los avisos no son críticos: se reintenta en la próxima actualización */ }
}

function route() {
  const [view, arg] = location.hash.slice(1).split('/');
  const name = Object.hasOwn(TITLES, view) ? view : 'resumen';
  $$('[data-view]').forEach((el) => { el.hidden = el.dataset.view !== name; });
  for (const link of $$('.tabs a')) {
    if (link.getAttribute('href') === `#${name}`) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  document.title = `${TITLES[name]} · Panel de Orby Technologic`;

  if (name === 'resumen') loadDashboard();
  if (name === 'consultas') showConsultas(/^\d+$/.test(arg) ? Number(arg) : null);
  if (name === 'ajustes') {
    loadAjustes();
    if (arg === 'clave') {
      $('#password-card').scrollIntoView({ block: 'start' });
      $('#pw-actual').focus({ preventScroll: true });
    }
  }
}

$('#logout').addEventListener('click', async () => {
  try {
    await api('/logout', { method: 'POST' });
    location.reload();
  } catch (err) {
    toast(err.userMessage, 'error');
  }
});
$('#notice-mail-link').addEventListener('click', showFailedOnly);

initDashboard();
initConsultas({ changed: refreshStatus });
initAjustes({ changed: refreshStatus });
window.addEventListener('hashchange', route);
refreshStatus();
route();
setInterval(() => { if (!document.hidden) refreshStatus(); }, 60_000);
