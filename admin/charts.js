// Gráficos del panel sobre Chart.js (servido desde este mismo sitio).
/* global Chart */
import { num } from './labels.js';

// Paleta validada para daltonismo y contraste sobre blanco. El color sigue a la serie, no a su puesto.
export const COLOR = { views: '#4F46E5', visitors: '#5E9A1F', extra: '#DB2777' };
const INK = { text: '#1E1B3A', soft: '#525A70', grid: 'rgba(30, 27, 58, .08)', surface: '#FFFFFF' };

const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
Chart.defaults.font.family = '"Plus Jakarta Sans", system-ui, sans-serif';
Chart.defaults.font.size = 12;
Chart.defaults.color = INK.soft;
Chart.defaults.maintainAspectRatio = false;
Chart.defaults.animation = reduced.matches ? false : { duration: 500, easing: 'easeOutQuart' };
Object.assign(Chart.defaults.plugins.tooltip, {
  backgroundColor: INK.text, padding: 12, cornerRadius: 10, boxPadding: 6, usePointStyle: true,
});
Chart.defaults.plugins.legend.display = false; // las leyendas son HTML

const compact = (v) => (v >= 10_000 ? `${num(v / 1000)} mil` : num(v));

/** Línea vertical que acompaña al puntero. */
const crosshair = {
  id: 'crosshair',
  beforeDatasetsDraw({ ctx, tooltip, chartArea }) {
    if (!tooltip?.opacity) return;
    ctx.save();
    ctx.strokeStyle = 'rgba(30, 27, 58, .25)';
    ctx.beginPath();
    ctx.moveTo(tooltip.caretX, chartArea.top);
    ctx.lineTo(tooltip.caretX, chartArea.bottom);
    ctx.stroke();
    ctx.restore();
  },
};

export function lineChart(canvas, { labels, series, footer }) {
  return new Chart(canvas, {
    type: 'line',
    data: {
      labels,
      datasets: series.map((s) => ({
        label: s.label, data: s.data, borderColor: s.color, backgroundColor: `${s.color}1A`, fill: true,
        borderWidth: 2, cubicInterpolationMode: 'monotone', borderJoinStyle: 'round',
        pointRadius: 0, pointHoverRadius: 5, pointBackgroundColor: s.color, pointBorderColor: INK.surface, pointBorderWidth: 2,
      })),
    },
    options: {
      interaction: { mode: 'index', intersect: false },
      scales: {
        x: { grid: { display: false }, border: { color: INK.grid }, ticks: { maxRotation: 0, autoSkipPadding: 24 } },
        y: { beginAtZero: true, border: { display: false }, grid: { color: INK.grid }, ticks: { precision: 0, maxTicksLimit: 6, callback: compact } },
      },
      plugins: {
        tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${num(c.parsed.y)}`, footer: (items) => footer(items[0].dataIndex) } },
      },
    },
    plugins: [crosshair],
  });
}

/** Parte un texto en líneas de hasta `max` caracteres; una palabra más larga (un dominio) se recorta. */
function wrap(text, max) {
  const lines = [''];
  for (const raw of text.split(' ')) {
    const word = raw.length > max ? `${raw.slice(0, max - 1)}…` : raw;
    const last = lines.at(-1);
    if (last && last.length + word.length >= max) lines.push(word);
    else lines[lines.length - 1] = last ? `${last} ${word}` : word;
  }
  return lines;
}

/** Barras horizontales con el valor al final. `rows`: { label, sub?, value, tip? } */
export function barChart(canvas, { rows, color = COLOR.views, unit }) {
  const box = canvas.parentElement;
  const maxChars = Math.max(12, Math.floor((box.clientWidth * 0.45) / 7)); // ~7 px por letra, algo menos de medio gráfico
  const labels = rows.map((r) => [...wrap(r.label, maxChars), ...(r.sub ? [r.sub] : [])]);
  const lines = Math.max(...labels.map((l) => l.length));
  box.style.height = `${rows.length * Math.max(36, lines * 15 + 14) + 8}px`;
  const values = {
    id: 'values',
    afterDatasetsDraw(chart) {
      const { ctx } = chart;
      ctx.save();
      ctx.font = `700 12px ${Chart.defaults.font.family}`;
      ctx.fillStyle = INK.text;
      ctx.textBaseline = 'middle';
      chart.getDatasetMeta(0).data.forEach((bar, i) => ctx.fillText(num(rows[i].value), bar.x + 8, bar.y));
      ctx.restore();
    },
  };
  return new Chart(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [{ data: rows.map((r) => r.value), backgroundColor: color, borderRadius: { topRight: 4, bottomRight: 4 }, borderSkipped: false, maxBarThickness: 16, minBarLength: 2 }],
    },
    options: {
      indexAxis: 'y',
      layout: { padding: { right: 52 } },
      scales: {
        x: { display: false, beginAtZero: true },
        y: { grid: { display: false }, border: { display: false }, ticks: { color: INK.text, crossAlign: 'far', autoSkip: false, font: { weight: 500 } } },
      },
      plugins: {
        tooltip: {
          displayColors: false,
          callbacks: { title: (items) => rows[items[0].dataIndex].label, label: (c) => rows[c.dataIndex].tip ?? `${num(c.parsed.x)} ${unit}` },
        },
      },
    },
    plugins: [values],
  });
}

export function doughnutChart(canvas, { labels, data, colors, tip }) {
  return new Chart(canvas, {
    type: 'doughnut',
    data: { labels, datasets: [{ data, backgroundColor: colors, borderColor: INK.surface, borderWidth: 2, borderRadius: 4 }] },
    options: { cutout: '72%', plugins: { tooltip: { callbacks: { label: (c) => ` ${tip(c.dataIndex)}` } } } },
  });
}
