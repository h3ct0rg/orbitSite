// Resumen: cuánta gente entra, qué mira y cuántas consultas genera.
import { api } from './api.js';
import { barChart, COLOR, doughnutChart, lineChart } from './charts.js';
import { $, $$, h, icon } from './dom.js';
import {
  buttonLabel, DAYS, dec, DEVICES, duration, num, PAGES, percent, plural, PROJECTS, SECTIONS, slotLabel, zoneLabel,
} from './labels.js';

const RANGE_TEXT = { hoy: 'Hoy', 7: 'En los últimos 7 días', 30: 'En los últimos 30 días', 90: 'En los últimos 90 días', 365: 'En los últimos 12 meses' };
const NO_VISITS = 'Aún no hay visitas en este periodo.';

let query = 'rango=30';
let rangeKey = '30';
let charts = []; // durante el pintado son funciones que crean el gráfico; después, los gráficos
let request;

/* ---------- Tarjetas ---------- */

function dataTable(caption, { columns, rows }) {
  // Las columnas numéricas (según su primera fila) van alineadas a la derecha.
  const align = columns.map((_, i) => (i > 0 && /^\d/.test(rows[0]?.[i] ?? '') ? 'is-num' : null));
  const cell = (value, i) => (i ? h('td', { class: align[i] }, String(value)) : h('th', { scope: 'row' }, String(value)));
  return h('table', { class: 'data-table' },
    h('caption', { class: 'sr-only' }, caption),
    h('thead', {}, h('tr', {}, columns.map((c, i) => h('th', { scope: 'col', class: align[i] }, c)))),
    h('tbody', {}, rows.map((r) => h('tr', {}, r.map(cell)))));
}

const tableRegion = (title, table, hidden) =>
  h('div', { class: 'card-table', hidden, tabindex: '0', role: 'region', 'aria-label': `Tabla: ${title}` }, dataTable(title, table));

/** Tarjeta con título, explicación y, si hay `table`, un botón para ver los mismos datos como tabla. */
function card({ title, help, span, table, empty }, ...content) {
  const id = `card-${title.toLowerCase().normalize('NFD').replace(/[^a-z]+/g, '-')}`;
  const head = h('div', { class: 'card-head' }, h('div', {}, h('h2', { id }, title), help && h('p', { class: 'card-help' }, help)));
  const root = h('section', { class: `panel-card span-${span}`, 'aria-labelledby': id }, head);
  if (empty) {
    root.append(h('p', { class: 'card-empty' }, empty));
    return root;
  }
  const body = h('div', { class: 'card-body' }, content);
  root.append(body);
  if (!table) return root;

  const region = tableRegion(title, table, true);
  const label = h('span', {}, 'Tabla');
  const button = h('button', { type: 'button', class: 'chip-btn', 'aria-pressed': 'false', 'aria-label': `Ver como tabla: ${title}` }, icon('table'), label);
  button.addEventListener('click', () => {
    const show = region.hidden;
    region.hidden = !show;
    body.hidden = show;
    button.setAttribute('aria-pressed', String(show));
    label.textContent = show ? 'Gráfico' : 'Tabla';
  });
  head.append(button);
  root.append(region);
  return root;
}

function canvasBox(label, className = '') {
  const canvas = h('canvas', { role: 'img', 'aria-label': label });
  return { canvas, box: h('div', { class: `chart ${className}` }, canvas) };
}

/** Lista con barra proporcional (HTML): se lee igual con o sin gráfico. */
function barList(rows, total) {
  const max = Math.max(...rows.map((r) => r.n), 1);
  return h('ul', { class: 'bar-list', role: 'list' }, rows.map((r) => {
    const fill = h('span', { class: 'bar-fill' });
    fill.style.width = `${(r.n / max) * 100}%`;
    return h('li', {},
      h('span', { class: 'bar-name' }, r.label, r.sub && h('small', {}, r.sub)),
      h('span', { class: 'bar-value' }, num(r.n), total && h('small', {}, percent(r.n, total))),
      h('span', { class: 'bar-track', 'aria-hidden': 'true' }, fill));
  }));
}

/* ---------- Indicadores ---------- */

function delta(current, previous, partial) {
  if (!previous) return h('p', { class: 'kpi-delta' }, 'Sin datos anteriores');
  const change = Math.round(((current - previous) / previous) * 100);
  if (!change) return h('p', { class: 'kpi-delta' }, 'Igual que antes');
  const up = change > 0;
  const versus = partial ? ' que el periodo anterior a esta misma hora' : ' que el periodo anterior';
  return h('p', { class: `kpi-delta ${up ? 'is-up' : 'is-down'}` }, icon(up ? 'up' : 'down'),
    h('span', {}, `${num(Math.abs(change))} % ${up ? 'más' : 'menos'}`, h('span', { class: 'sr-only' }, versus)));
}

function sparkline(points, key) {
  const values = points.map((p) => p[key]);
  const max = Math.max(...values);
  if (values.length < 3 || !max) return null;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 100 28');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('class', 'spark');
  svg.setAttribute('aria-hidden', 'true');
  const line = document.createElementNS(ns, 'polyline');
  line.setAttribute('points', values.map((v, i) => `${(i / (values.length - 1)) * 100},${26 - (v / max) * 24}`).join(' '));
  svg.append(line);
  return svg;
}

function kpiRow({ kpis: k, anterior: a, rango, evolucion }) {
  const tile = (key, iconName, label, value, hint, spark) =>
    h('li', { class: `kpi kpi--${iconName}` },
      h('p', { class: 'kpi-label' }, h('span', { class: 'kpi-icon' }, icon(iconName)), label),
      h('p', { class: 'kpi-value' }, value),
      delta(k[key], a[key], rango.parcial),
      h('p', { class: 'kpi-hint' }, hint),
      spark && sparkline(evolucion.puntos, spark));
  return h('ul', { class: 'kpis', role: 'list' },
    tile('vistas', 'eye', 'Vistas de página', num(k.vistas), 'Veces que se abrió tu página', 'vistas'),
    tile('visitantes', 'users', 'Visitantes', num(k.visitantes), 'Personas distintas por día *', 'visitantes'),
    tile('tiempoMedioMs', 'clock', 'Tiempo medio', duration(k.tiempoMedioMs), 'Lo que se queda cada visita'),
    tile('consultas', 'chat', 'Consultas', num(k.consultas), 'Recibidas por el formulario'),
    tile('conversion', 'target', 'Te escriben', k.conversion === null ? '—' : `${dec(k.conversion * 100)} %`, 'Consultas por cada 100 visitantes'));
}

/** Frase que resume el periodo: texto y, en negrita, lo importante. */
function headline({ kpis: k, anterior: a, secciones, rango }) {
  const when = RANGE_TEXT[rangeKey] ?? `Del ${slotLabel(rango.desde, true)} al ${slotLabel(rango.hasta, true)}`;
  const bold = (text) => h('strong', {}, text);
  if (!k.vistas && !k.consultas) return [`${when} todavía no hay visitas. En cuanto alguien entre a tu página, lo verás aquí.`];

  const parts = [`${when} ${k.visitantes === 1 ? 'entró' : 'entraron'} `, bold(plural(k.visitantes, 'visitante', 'visitantes'))];
  const change = a.visitantes ? Math.round(((k.visitantes - a.visitantes) / a.visitantes) * 100) : 0;
  const versus = rangeKey === 'hoy' ? ' que ayer a esta misma hora' : ' que en el periodo anterior';
  if (change) parts.push(', ', bold(`${num(Math.abs(change))} % ${change > 0 ? 'más' : 'menos'}`), versus);
  parts.push('. ');
  // La portada la ve todo el mundo: no dice nada sobre el interés.
  const top = secciones.find((s) => s.seccion !== 'inicio');
  if (top) parts.push('Lo que más miran es ', bold(SECTIONS[top.seccion]), '. ');
  if (k.consultas) parts.push(k.consultas === 1 ? 'Te llegó ' : 'Te llegaron ', bold(plural(k.consultas, 'consulta', 'consultas')), '.');
  else parts.push('Aún no llegaron consultas.');
  return parts;
}

/* ---------- Gráficos ---------- */

function evolutionCard({ evolucion: { unidad, puntos } }) {
  const total = (key) => num(puntos.reduce((n, p) => n + p[key], 0));
  const { canvas, box } = canvasBox(`Evolución: ${total('vistas')} vistas y ${total('visitantes')} visitantes en el periodo. Con el botón Tabla puedes ver cada valor.`, 'chart--tall');
  const labels = puntos.map((p) => slotLabel(p.clave));
  charts.push(() => lineChart(canvas, {
    labels,
    series: [
      { label: 'Vistas', data: puntos.map((p) => p.vistas), color: COLOR.views },
      { label: 'Visitantes', data: puntos.map((p) => p.visitantes), color: COLOR.visitors },
    ],
    footer: (i) => (puntos[i].consultas ? plural(puntos[i].consultas, 'consulta recibida', 'consultas recibidas') : ''),
  }));
  const [column, help] = { hora: ['Hora', 'Hora por hora'], dia: ['Día', 'Día por día'], mes: ['Mes', 'Mes por mes'] }[unidad];
  return card({
    title: 'Evolución de las visitas', help, span: 8,
    table: { columns: [column, 'Vistas', 'Visitantes', 'Consultas'], rows: puntos.map((p, i) => [labels[i], num(p.vistas), num(p.visitantes), num(p.consultas)]) },
  },
  h('ul', { class: 'legend', role: 'list' }, h('li', { class: 'dot dot--views' }, 'Vistas'), h('li', { class: 'dot dot--visitors' }, 'Visitantes')),
  box);
}

function funnelCard({ embudo: e }) {
  const steps = [
    ['Entraron a tu página', e.visitas], ['Vieron tus proyectos', e.proyectos], ['Llegaron a Contacto', e.contacto],
    ['Empezaron el formulario', e.formulario], ['Enviaron su consulta', e.envio],
  ];
  return card({ title: 'El camino hasta escribirte', help: 'De todas las visitas, cuántas dieron cada paso', span: 4 },
    h('ol', { class: 'funnel', role: 'list' }, steps.map(([label, n]) => {
      const fill = h('span', { class: 'funnel-fill' });
      fill.style.width = `${n ? Math.max(1.5, (n / e.visitas) * 100) : 0}%`;
      return h('li', {},
        h('span', { class: 'funnel-label' }, label),
        h('span', { class: 'funnel-value' }, num(n), h('small', {}, percent(n, e.visitas))),
        h('span', { class: 'funnel-track', 'aria-hidden': 'true' }, fill));
    })));
}

function barCard({ title, help, span, rows, unit, columns, empty = NO_VISITS, color }) {
  if (!rows.length) return card({ title, help, span, empty });
  const { canvas, box } = canvasBox(`${title}. Primero: ${rows[0].label}, ${num(rows[0].value)} ${unit}. Con el botón Tabla puedes ver cada valor.`);
  charts.push(() => barChart(canvas, { rows, unit, color }));
  return card({ title, help, span, table: { columns, rows: rows.map((r) => r.cells ?? [r.label, num(r.value)]) } }, box);
}

function sectionsCard({ secciones }) {
  return barCard({
    title: 'Qué partes miran más', help: 'Cuántas veces se vio cada sección y cuánto se quedan en ella', span: 6, unit: 'veces vista',
    columns: ['Sección', 'Veces vista', 'Tiempo medio'],
    rows: secciones.map((s) => {
      const label = SECTIONS[s.seccion] ?? s.seccion;
      return { label, sub: `${duration(s.ms)} de media`, value: s.vistas, tip: `${num(s.vistas)} veces vista, ${duration(s.ms)} de media`, cells: [label, num(s.vistas), duration(s.ms)] };
    }),
  });
}

function devicesCard({ dispositivos }) {
  const title = 'Desde qué aparato entran';
  const total = dispositivos.reduce((n, d) => n + d.n, 0);
  const colors = { movil: COLOR.views, computadora: COLOR.visitors, tablet: COLOR.extra };
  const { canvas, box } = canvasBox(`${title}: ${dispositivos.map((d) => `${DEVICES[d.nombre]} ${percent(d.n, total)}`).join(', ')}`, 'chart--ring');
  charts.push(() => doughnutChart(canvas, {
    labels: dispositivos.map((d) => DEVICES[d.nombre]),
    data: dispositivos.map((d) => d.n),
    colors: dispositivos.map((d) => colors[d.nombre]),
    tip: (i) => `${plural(dispositivos[i].n, 'visita', 'visitas')} (${percent(dispositivos[i].n, total)})`,
  }));
  const [first] = dispositivos;
  box.append(h('p', { class: 'ring-center', 'aria-hidden': 'true' }, h('strong', {}, `${Math.round((first.n / total) * 100)} %`), DEVICES[first.nombre]));
  const legend = dispositivos.map((d) => h('li', { class: `dot dot--${d.nombre}` }, h('span', {}, DEVICES[d.nombre]), h('strong', {}, percent(d.n, total))));
  return card({
    title, help: 'Porcentaje de visitas', span: 4,
    table: { columns: ['Aparato', 'Visitas', 'Porcentaje'], rows: dispositivos.map((d) => [DEVICES[d.nombre], num(d.n), percent(d.n, total)]) },
  }, box, h('ul', { class: 'legend legend--stack', role: 'list' }, legend));
}

function heatCard({ calor }) {
  const max = Math.max(...calor.flat());
  const hour = (x) => `${String(x % 24).padStart(2, '0')}:00`;
  const describe = (d, x) => `${DAYS[d]} de ${hour(x)} a ${hour(x + 1)}, ${plural(calor[d][x], 'vista', 'vistas')}`;
  const bestDay = calor.findIndex((row) => row.includes(max));
  const best = `Tu mejor momento: ${describe(bestDay, calor[bestDay].indexOf(max))}`;
  const readout = h('p', { class: 'heat-readout' }, best);

  const columnHead = (_, x) => h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, hour(x)), x % 3 === 0 && h('span', { 'aria-hidden': 'true' }, String(x)));
  const cell = (n, x, d) => h('td', { class: `lv${n ? Math.ceil((n / max) * 5) : 0}`, 'data-d': d, 'data-h': x }, h('span', { class: 'sr-only' }, num(n)));
  const table = h('table', { class: 'heat' },
    h('caption', { class: 'sr-only' }, 'Vistas por día de la semana y hora, en hora de Bolivia'),
    h('thead', {}, h('tr', {}, h('td', {}), calor[0].map(columnHead))),
    h('tbody', {}, calor.map((row, d) => h('tr', {},
      h('th', { scope: 'row' }, h('span', { class: 'sr-only' }, DAYS[d]), h('span', { 'aria-hidden': 'true' }, DAYS[d].slice(0, 3))),
      row.map((n, x) => cell(n, x, d))))));
  table.addEventListener('pointerover', (e) => {
    const target = e.target.closest('[data-d]');
    const text = target ? describe(Number(target.dataset.d), Number(target.dataset.h)) : best;
    readout.textContent = text[0].toUpperCase() + text.slice(1);
  });
  table.addEventListener('pointerleave', () => { readout.textContent = best; });

  return card({ title: 'Cuándo te visitan', help: 'Día de la semana y hora, en hora de Bolivia', span: 8 }, table,
    h('div', { class: 'heat-foot' }, readout,
      h('p', { class: 'heat-scale', 'aria-hidden': 'true' }, 'Menos', [0, 1, 2, 3, 4, 5].map((n) => h('i', { class: `lv${n}` })), 'Más')));
}

const listCard = ({ title, help, rows, total }) => card({ title, help, span: 4, empty: !rows.length && NO_VISITS }, barList(rows, total));

function campaignsCard({ campanas }) {
  const title = 'Campañas';
  const table = {
    columns: ['Campaña', 'Origen', 'Medio', 'Visitas', 'Enviaron consulta'],
    rows: campanas.map((c) => [c.campana || '(sin nombre)', c.fuente || '—', c.medio || '—', num(c.visitas), num(c.envios)]),
  };
  return card({
    title, help: 'Visitas que llegaron por anuncios o publicaciones con enlace etiquetado', span: 12,
    empty: !campanas.length && `Sin visitas de campañas. Para medir una publicación, comparte tu enlace así: ${location.host}/?utm_source=facebook&utm_campaign=navidad`,
  }, tableRegion(title, table, false));
}

function cards(d) {
  const total = d.embudo.visitas;
  const named = (rows, label = (x) => x) => rows.map((r) => ({ label: label(r.nombre), n: r.n }));
  return h('div', { class: 'grid' },
    evolutionCard(d),
    funnelCard(d),
    sectionsCard(d),
    barCard({
      title: 'Botones más pulsados', help: 'Lo que más invita a hacer clic', span: 6, unit: 'clics', empty: 'Nadie pulsó botones en este periodo.',
      columns: ['Botón', 'Clics'], rows: d.botones.map((c) => ({ label: buttonLabel(c.nombre), value: c.n })),
    }),
    barCard({
      title: 'Proyectos que más abren', help: 'Clics en “Visitar sitio”', span: 4, unit: 'clics', empty: 'Nadie abrió proyectos en este periodo.', color: COLOR.visitors,
      columns: ['Proyecto', 'Clics'], rows: d.proyectos.map((c) => ({ label: PROJECTS[c.nombre] ?? c.nombre, value: c.n })),
    }),
    barCard({
      title: 'De dónde llegan', help: '“Directo”: escribieron la dirección o abrieron un enlace de un chat', span: 4, unit: 'visitas',
      columns: ['Procedencia', 'Visitas'], rows: d.procedencia.map((r) => ({ label: r.nombre, value: r.n })),
    }),
    devicesCard(d),
    heatCard(d),
    listCard({ title: 'Páginas', help: 'Vistas, tiempo medio y cuánto recorren', rows: d.paginas.map((p) => ({ label: PAGES[p.ruta] ?? p.ruta, sub: `${duration(p.ms)} · recorren el ${p.scroll} %`, n: p.vistas })) }),
    listCard({ title: 'Navegador', help: 'Con qué programa abren tu página', total, rows: named(d.navegadores) }),
    listCard({ title: 'Sistema', help: 'El de su celular o computadora', total, rows: named(d.sistemas) }),
    listCard({ title: 'Ubicación aproximada', help: 'Según la zona horaria de su aparato', total, rows: named(d.zonas, zoneLabel) }),
    campaignsCard(d));
}

const emptyState = () => h('section', { class: 'panel-card empty-state' },
  h('h2', {}, 'Todavía no hay visitas en este periodo'),
  h('p', {}, 'Comparte tu página en tus redes o con tus clientes y vuelve por aquí: verás qué miran, desde dónde llegan y cuántos te escriben.'),
  h('a', { class: 'btn btn--secondary btn--sm', href: '/', target: '_blank', rel: 'noopener' }, 'Abrir mi página'));

/* ---------- Carga ---------- */

function clearCharts() {
  charts.forEach((c) => c.destroy?.());
  charts = [];
}

/** Las horas de hoy que aún no llegan no son "cero visitas": se quitan del gráfico. */
function dropFutureHours({ rango, evolucion }) {
  if (evolucion.unidad !== 'hora' || !rango.parcial) return;
  const hourNow = new Date(Date.now() - 4 * 3_600_000).getUTCHours(); // Bolivia, UTC−4
  evolucion.puntos.length = hourNow + 1;
}

function render(data) {
  clearCharts();
  dropFutureHours(data);
  const { rango: r } = data;
  $('#dash-headline').replaceChildren(...headline(data));
  const span = (from, to) => (from === to ? slotLabel(from, true) : `${slotLabel(from, true)} al ${slotLabel(to, true)}`);
  $('#range-text').textContent = `${span(r.desde, r.hasta)}, comparado con ${span(r.anteriorDesde, r.anteriorHasta)}${r.parcial ? ' hasta esta misma hora' : ''}`;

  const nodes = [kpiRow(data)];
  if (data.kpis.vistas) {
    nodes.push(cards(data), h('p', { class: 'footnote' }, '* Contamos a cada persona una vez por día. Para cuidar su privacidad no la reconocemos de un día para otro: si vuelve mañana, suma de nuevo. No se cuentan robots ni navegadores marcados como “no contar”.'));
  } else nodes.push(emptyState());
  $('#dash-content').replaceChildren(...nodes);
  // Los gráficos se crean con su contenedor ya en la página, para que midan bien.
  charts = charts.map((create) => create());
}

export async function loadDashboard() {
  const content = $('#dash-content');
  request?.abort();
  const mine = new AbortController();
  request = mine;
  content.setAttribute('aria-busy', 'true');
  try {
    render(await api(`/metricas?${query}`, { signal: mine.signal }));
  } catch (err) {
    if (err.name === 'AbortError') return;
    console.error(err);
    clearCharts();
    $('#dash-headline').textContent = 'No pudimos cargar tus datos.';
    content.replaceChildren(h('section', { class: 'panel-card empty-state', role: 'alert' },
      h('h2', {}, 'No pudimos cargar el resumen'),
      h('p', {}, err.userMessage ?? 'Algo no salió bien al mostrar los datos.'),
      h('button', { type: 'button', class: 'btn btn--primary btn--sm', onclick: loadDashboard }, 'Volver a intentar')));
  }
  content.setAttribute('aria-busy', 'false');
}

function customRangeError(from, to) {
  if (!from || !to) return 'Elige las dos fechas.';
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  if (days < 0) return 'La primera fecha debe ser anterior a la segunda.';
  if (days > 730) return 'Elige como máximo dos años.';
  return Date.parse(from) > Date.now() ? 'Elige fechas que ya pasaron.' : '';
}

export function initDashboard() {
  const form = $('#range-custom');
  $$('input[name="rango"]').forEach((input) => input.addEventListener('change', () => {
    form.hidden = input.value !== 'otro';
    if (input.value === 'otro') return;
    rangeKey = input.value;
    query = `rango=${rangeKey}`;
    loadDashboard();
  }));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const from = $('#range-from').value;
    const to = $('#range-to').value;
    const error = customRangeError(from, to);
    $('#range-error').textContent = error;
    if (error) return;
    rangeKey = 'otro';
    query = `desde=${from}&hasta=${to}`;
    loadDashboard();
  });
}
