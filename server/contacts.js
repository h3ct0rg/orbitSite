// Consultas del formulario: guardado, listado, estados y exportación.
import { foldText } from './db.js';
import { localDateTime } from './time.js';
import { OPTIONS } from '../public/assets/js/validation.js';

export const ESTADOS = ['nueva', 'atendida', 'archivada'];
export const PAGE_SIZE = 20;

const LIST_COLUMNS = 'id, creada_en, nombre, email, empresa, tipo, estado, correo, correo_error, substr(mensaje, 1, 160) AS extracto';

function whereFrom({ estado, q, fallidos } = {}) {
  const parts = [];
  const params = [];
  if (ESTADOS.includes(estado)) {
    parts.push('estado = ?');
    params.push(estado);
  }
  if (fallidos) parts.push("correo = 'fallido'");
  const term = foldText(typeof q === 'string' ? q : '').trim().slice(0, 100);
  if (term) {
    parts.push("sin_acentos(nombre || ' ' || email || ' ' || empresa || ' ' || mensaje) LIKE ? ESCAPE '\\'");
    params.push(`%${term.replace(/[\\%_]/g, '\\$&')}%`);
  }
  return { sql: parts.length ? `WHERE ${parts.join(' AND ')}` : '', params };
}

export function createContactStore(db) {
  const insert = db.prepare(`INSERT INTO contacts (creada_en, nombre, email, empresa, tipo, presupuesto, plazo, mensaje)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  const byId = db.prepare('SELECT * FROM contacts WHERE id = ?');
  const updateMail = db.prepare('UPDATE contacts SET correo = ?, correo_error = ?, correo_en = ? WHERE id = ?');

  return {
    /** Guarda una consulta YA validada y devuelve su id. */
    save(data, now = Date.now()) {
      const { lastInsertRowid } = insert.run(
        now, data.nombre, data.email, data.empresa, data.tipo, data.presupuesto, data.plazo, data.mensaje,
      );
      return Number(lastInsertRowid);
    },
    get: (id) => byId.get(id) ?? null,
    setMail: (id, correo, error = '', now = Date.now()) => updateMail.run(correo, error, now, id),
    setEstado: (id, estado) => db.prepare('UPDATE contacts SET estado = ? WHERE id = ?').run(estado, id).changes > 0,
    remove: (id) => db.prepare('DELETE FROM contacts WHERE id = ?').run(id).changes > 0,

    list({ pagina = 1, ...filters } = {}) {
      const { sql, params } = whereFrom(filters);
      const total = db.prepare(`SELECT COUNT(*) AS n FROM contacts ${sql}`).get(...params).n;
      const paginas = Math.max(1, Math.ceil(total / PAGE_SIZE));
      const actual = Math.min(Math.max(1, pagina), paginas);
      const items = db
        .prepare(`SELECT ${LIST_COLUMNS} FROM contacts ${sql} ORDER BY creada_en DESC, id DESC LIMIT ? OFFSET ?`)
        .all(...params, PAGE_SIZE, (actual - 1) * PAGE_SIZE);
      return { items, total, pagina: actual, paginas };
    },
    /** Contadores para los avisos del panel. */
    counters() {
      const row = db.prepare("SELECT COUNT(*) FILTER (WHERE estado = 'nueva') AS nuevas, COUNT(*) FILTER (WHERE correo = 'fallido') AS fallidos FROM contacts").get();
      return { nuevas: row.nuevas, fallidos: row.fallidos };
    },
    /** Correos que quedaron a medias al apagarse el servidor: se marcan para reenviarlos desde el panel. */
    failInterrupted() {
      return Number(db.prepare("UPDATE contacts SET correo = 'fallido', correo_error = 'EINTERRUPTED' WHERE correo = 'pendiente'").run().changes);
    },
    exportCsv(filters) {
      const { sql, params } = whereFrom(filters);
      return toCsv(db.prepare(`SELECT * FROM contacts ${sql} ORDER BY creada_en DESC, id DESC`).all(...params));
    },
  };
}

/** Celda CSV segura: neutraliza fórmulas (= + - @ tab CR) y escapa comillas. */
export function csvCell(value) {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

// Separador ";": es el que Excel espera con configuración regional en español.
const CSV_COLUMNS = [
  ['Fecha (hora de Bolivia)', (c) => localDateTime(c.creada_en)],
  ['Nombre', (c) => c.nombre],
  ['Correo', (c) => c.email],
  ['Empresa', (c) => c.empresa],
  ['Tipo de proyecto', (c) => OPTIONS.tipo[c.tipo] || c.tipo],
  ['Presupuesto', (c) => OPTIONS.presupuesto[c.presupuesto] || c.presupuesto],
  ['Plazo', (c) => OPTIONS.plazo[c.plazo] || c.plazo],
  ['Mensaje', (c) => c.mensaje],
  ['Estado', (c) => c.estado],
  ['Aviso por correo', (c) => c.correo],
];

export function toCsv(rows) {
  const lines = [CSV_COLUMNS.map(([title]) => csvCell(title)), ...rows.map((r) => CSV_COLUMNS.map(([, get]) => csvCell(get(r))))];
  return `\uFEFF${lines.map((cells) => cells.join(';')).join('\r\n')}\r\n`;
}
