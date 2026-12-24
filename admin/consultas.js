// Bandeja de consultas: lista con filtros a la izquierda, detalle a la derecha.
import { api } from './api.js';
import { $, $$, h, icon, toast, whileBusy } from './dom.js';
import { fullDate, listDate, mailErrorText, optionLabel, plural, STATES } from './labels.js';

const filters = { estado: '', q: '', correo: '' };
let pagina = 1;
let selected = null;
let onChange = () => {};
let listRequest = 0;

const params = (extra = {}) => new URLSearchParams(Object.entries({ ...filters, ...extra }).filter(([, v]) => v)).toString();
const badge = (estado) => h('span', { class: `badge badge--${estado}` }, STATES[estado]);
const backLink = () => h('a', { class: 'back-link', href: '#consultas' }, icon('back'), 'Volver a la lista');

/* ---------- Lista ---------- */

function listItem(c) {
  return h('li', {}, h('a', { class: 'msg', href: `#consultas/${c.id}`, 'aria-current': c.id === selected && 'true' },
    h('span', { class: 'msg-top' }, h('strong', {}, c.nombre), h('time', { datetime: new Date(c.creada_en).toISOString() }, listDate(c.creada_en))),
    h('span', { class: 'msg-type' }, optionLabel('tipo', c.tipo), c.empresa && ` · ${c.empresa}`),
    h('span', { class: 'msg-text' }, c.extracto),
    h('span', { class: 'msg-badges' }, badge(c.estado), c.correo === 'fallido' && h('span', { class: 'badge badge--error' }, icon('alert'), 'No te llegó el correo'))));
}

function emptyList() {
  const filtered = Object.values(filters).some(Boolean);
  return h('li', { class: 'msg-empty' },
    h('strong', {}, filtered ? 'Nada coincide con tu búsqueda' : 'Aún no tienes consultas'),
    h('span', {}, filtered ? 'Prueba con otra palabra o quita los filtros.' : 'Cuando alguien te escriba desde el formulario, aparecerá aquí y te llegará un correo.'));
}

async function loadList() {
  const mine = (listRequest += 1);
  const list = $('#msg-list');
  $('#export-csv').href = `/admin/api/consultas.csv?${params()}`;
  list.setAttribute('aria-busy', 'true');
  try {
    const data = await api(`/consultas?${params({ pagina })}`);
    if (mine !== listRequest) return;
    pagina = data.pagina;
    $('#msg-count').textContent = plural(data.total, 'consulta', 'consultas');
    list.replaceChildren(...(data.items.length ? data.items.map(listItem) : [emptyList()]));
    $('#pager').hidden = data.paginas < 2;
    $('#page-text').textContent = `Página ${data.pagina} de ${data.paginas}`;
    $('#page-prev').disabled = data.pagina <= 1;
    $('#page-next').disabled = data.pagina >= data.paginas;
  } catch (err) {
    if (mine !== listRequest) return;
    $('#msg-count').textContent = '';
    list.replaceChildren(h('li', { class: 'msg-empty', role: 'alert' },
      h('strong', {}, 'No pudimos cargar las consultas'), h('span', {}, err.userMessage),
      h('button', { type: 'button', class: 'btn btn--secondary btn--sm', onclick: loadList }, 'Volver a intentar')));
  }
  list.setAttribute('aria-busy', 'false');
}

/* ---------- Detalle ---------- */

function replyHref(c) {
  const address = encodeURIComponent(c.email).replace(/%40/g, '@');
  const subject = encodeURIComponent('Re: tu consulta a Orby Technologic');
  const body = encodeURIComponent(`Hola, ${c.nombre}:\n\nGracias por escribirnos.\n\n`);
  return `mailto:${address}?subject=${subject}&body=${body}`;
}

function refreshAll(id) {
  openDetail(id);
  loadList();
  onChange();
}

async function resend(c, button) {
  await whileBusy(button, async () => {
    try {
      const result = await api(`/consultas/${c.id}/reenviar`, { method: 'POST' });
      if (result.correo === 'enviado') toast('Listo: el correo ya salió.');
      else toast(mailErrorText(result.error), 'error');
    } catch (err) {
      toast(err.status === 409 ? 'Este correo ya se envió o se está enviando.' : err.userMessage, 'error');
    }
  });
  refreshAll(c.id);
}

async function changeState(c, estado, button) {
  await whileBusy(button, async () => {
    try {
      await api(`/consultas/${c.id}`, { method: 'PATCH', body: { estado } });
      toast(`Consulta marcada como ${STATES[estado].toLowerCase()}.`);
      refreshAll(c.id);
    } catch (err) {
      toast(err.userMessage, 'error');
    }
  });
}

function mailStatus(c) {
  if (c.correo === 'enviado') return h('p', { class: 'mail-status is-ok' }, icon('check'), h('span', {}, 'Te enviamos esta consulta por correo.'));
  if (c.enviando) return h('p', { class: 'mail-status' }, icon('clock'), h('span', {}, 'Enviando el aviso a tu correo…'));
  return h('div', { class: 'mail-status is-error' }, icon('alert'),
    h('div', {}, h('strong', {}, 'Esta consulta no te llegó por correo'), h('p', {}, mailErrorText(c.correo_error), c.correo_error && ` (código ${c.correo_error})`)),
    h('button', { type: 'button', class: 'btn btn--secondary btn--sm', onclick: (e) => resend(c, e.currentTarget) }, icon('refresh'), 'Reenviar correo'));
}

function renderDetail(c) {
  const stateButton = (estado, label, iconName) => c.estado !== estado
    && h('button', { type: 'button', class: 'btn btn--secondary btn--sm', onclick: (e) => changeState(c, estado, e.currentTarget) }, icon(iconName), label);
  const fact = (label, value) => h('div', {}, h('dt', {}, label), h('dd', {}, value));

  $('#detail').replaceChildren(
    backLink(),
    h('div', { class: 'detail-head' }, h('div', {}, h('h2', { id: 'detail-title', tabindex: '-1' }, c.nombre), h('p', { class: 'detail-sub' }, fullDate(c.creada_en))), badge(c.estado)),
    mailStatus(c),
    h('p', { class: 'detail-message' }, c.mensaje),
    h('dl', { class: 'facts' },
      fact('Correo', h('a', { class: 'text-link', href: replyHref(c) }, c.email)),
      fact('Empresa', c.empresa || 'No indicada'),
      fact('Tipo de proyecto', optionLabel('tipo', c.tipo)),
      fact('Presupuesto', optionLabel('presupuesto', c.presupuesto)),
      fact('Plazo', optionLabel('plazo', c.plazo))),
    h('div', { class: 'detail-actions' },
      h('a', { class: 'btn btn--primary btn--sm', href: replyHref(c) }, icon('mail'), 'Responder por correo'),
      ...[stateButton('atendida', 'Marcar atendida', 'check'), stateButton('archivada', 'Archivar', 'archive'), stateButton('nueva', 'Volver a nueva', 'refresh')].filter(Boolean),
      h('button', { type: 'button', class: 'btn btn--danger btn--sm', onclick: () => confirmDelete(c) }, icon('trash'), 'Eliminar')));
}

function confirmDelete(c) {
  const dialog = $('#delete-dialog');
  $('#delete-name').textContent = c.nombre;
  dialog.returnValue = '';
  dialog.onclose = async () => {
    if (dialog.returnValue !== 'eliminar') return;
    try {
      await api(`/consultas/${c.id}`, { method: 'DELETE' });
      toast('Consulta eliminada.');
      onChange();
      location.hash = '#consultas';
    } catch (err) {
      toast(err.userMessage, 'error');
    }
  };
  dialog.showModal();
}

async function openDetail(id, focus = false) {
  try {
    const { consulta } = await api(`/consultas/${id}`);
    if (selected !== id) return; // se eligió otra mientras cargaba
    renderDetail(consulta);
    if (focus) $('#detail-title').focus({ preventScroll: true });
  } catch (err) {
    if (selected === id) $('#detail').replaceChildren(backLink(), h('p', { class: 'detail-empty', role: 'alert' }, err.userMessage));
  }
}

/** Muestra la bandeja; con `id` abre además esa consulta. */
export function showConsultas(id) {
  const needsList = !id || !$('#msg-list').children.length;
  selected = id;
  $('#inbox').classList.toggle('has-selection', Boolean(id));
  for (const link of $$('.msg')) {
    if (link.getAttribute('href') === `#consultas/${id}`) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
  }
  if (needsList) loadList();
  if (!id) {
    $('#detail').replaceChildren(h('p', { class: 'detail-empty' }, 'Elige una consulta de la lista para leerla completa.'));
    return;
  }
  openDetail(id, true);
  if (window.matchMedia('(max-width: 1023.98px)').matches) window.scrollTo(0, 0);
}

/** Deja en la lista solo las consultas que no llegaron por correo. */
export function showFailedOnly() {
  $('#filter-failed').checked = true;
  filters.correo = 'fallido';
  pagina = 1;
  loadList();
}

export function initConsultas({ changed }) {
  onChange = changed;
  let timer;
  const setFilter = (name, value) => {
    filters[name] = value;
    pagina = 1;
    loadList();
  };
  $('#msg-search').addEventListener('input', (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => setFilter('q', e.target.value.trim()), 250);
  });
  $('#filter-state').addEventListener('change', (e) => setFilter('estado', e.target.value));
  $('#filter-failed').addEventListener('change', (e) => setFilter('correo', e.target.checked ? 'fallido' : ''));
  $('#page-prev').addEventListener('click', () => { pagina -= 1; loadList(); });
  $('#page-next').addEventListener('click', () => { pagina += 1; loadList(); });
}
