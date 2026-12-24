// Base de datos local: un único archivo SQLite con el módulo integrado `node:sqlite`
// (sin motor externo ni dependencia nativa). Aquí viven consultas, tráfico, ajustes y sesiones.
import { chmodSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

export const DEFAULT_DB_PATH = fileURLToPath(new URL('../data/orby.db', import.meta.url));

// Cada entrada lleva el esquema de la versión N-1 a la N. Nunca edites una ya publicada: añade otra.
const MIGRATIONS = [
  `
  CREATE TABLE settings (
    clave TEXT PRIMARY KEY,
    valor TEXT NOT NULL,
    actualizado_en INTEGER NOT NULL
  ) WITHOUT ROWID;

  CREATE TABLE admin_credentials (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    clave_hash TEXT NOT NULL,
    entorno_hash TEXT NOT NULL,
    actualizado_en INTEGER NOT NULL
  );

  CREATE TABLE admin_sessions (
    token_hash TEXT PRIMARY KEY,
    credencial TEXT NOT NULL,
    creada_en INTEGER NOT NULL,
    caduca_en INTEGER NOT NULL
  ) WITHOUT ROWID;

  CREATE TABLE contacts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    creada_en INTEGER NOT NULL,
    nombre TEXT NOT NULL,
    email TEXT NOT NULL,
    empresa TEXT NOT NULL DEFAULT '',
    tipo TEXT NOT NULL,
    presupuesto TEXT NOT NULL DEFAULT '',
    plazo TEXT NOT NULL DEFAULT '',
    mensaje TEXT NOT NULL,
    estado TEXT NOT NULL DEFAULT 'nueva' CHECK (estado IN ('nueva', 'atendida', 'archivada')),
    correo TEXT NOT NULL DEFAULT 'pendiente' CHECK (correo IN ('pendiente', 'enviado', 'fallido')),
    correo_error TEXT NOT NULL DEFAULT '',
    correo_en INTEGER
  );
  CREATE INDEX contacts_fecha ON contacts (creada_en);
  CREATE INDEX contacts_estado ON contacts (estado, creada_en);
  CREATE INDEX contacts_correo ON contacts (correo) WHERE correo <> 'enviado';

  -- Sal del día para anonimizar visitantes. Solo existe la de hoy: la anterior se borra.
  CREATE TABLE analytics_salt (
    dia INTEGER PRIMARY KEY,
    sal BLOB NOT NULL
  );

  -- "dia" = días desde 1970-01-01 en hora de Bolivia (UTC-4).
  CREATE TABLE visits (
    id INTEGER PRIMARY KEY,
    visitante BLOB NOT NULL,
    primera INTEGER NOT NULL,
    dia INTEGER NOT NULL,
    hora INTEGER NOT NULL,
    inicio INTEGER NOT NULL,
    ultima INTEGER NOT NULL,
    vistas INTEGER NOT NULL DEFAULT 0,
    procedencia TEXT NOT NULL DEFAULT '',
    utm_source TEXT NOT NULL DEFAULT '',
    utm_medium TEXT NOT NULL DEFAULT '',
    utm_campaign TEXT NOT NULL DEFAULT '',
    dispositivo TEXT NOT NULL,
    navegador TEXT NOT NULL,
    sistema TEXT NOT NULL,
    idioma TEXT NOT NULL DEFAULT '',
    zona TEXT NOT NULL DEFAULT '',
    vio_proyectos INTEGER NOT NULL DEFAULT 0,
    vio_contacto INTEGER NOT NULL DEFAULT 0,
    inicio_form INTEGER NOT NULL DEFAULT 0,
    envio_form INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX visits_visitante ON visits (visitante, ultima);
  CREATE INDEX visits_dia ON visits (dia);

  CREATE TABLE pageviews (
    id INTEGER PRIMARY KEY,
    clave TEXT NOT NULL UNIQUE,
    visita INTEGER NOT NULL REFERENCES visits (id) ON DELETE CASCADE,
    en INTEGER NOT NULL,
    dia INTEGER NOT NULL,
    hora INTEGER NOT NULL,
    ruta TEXT NOT NULL,
    visible_ms INTEGER NOT NULL DEFAULT 0,
    scroll INTEGER NOT NULL DEFAULT 0,
    eventos INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX pageviews_visita ON pageviews (visita);
  CREATE INDEX pageviews_panel ON pageviews (dia, hora, ruta, visible_ms, scroll, en);

  CREATE TABLE events (
    id INTEGER PRIMARY KEY,
    vista INTEGER NOT NULL REFERENCES pageviews (id) ON DELETE CASCADE,
    en INTEGER NOT NULL,
    dia INTEGER NOT NULL,
    tipo TEXT NOT NULL,
    nombre TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX events_vista ON events (vista);
  CREATE INDEX events_panel ON events (dia, tipo, nombre);

  -- Detalle por vista (temporal, para sumar solo la diferencia) y su acumulado diario.
  CREATE TABLE section_views (
    vista INTEGER NOT NULL REFERENCES pageviews (id) ON DELETE CASCADE,
    seccion TEXT NOT NULL,
    ms INTEGER NOT NULL,
    PRIMARY KEY (vista, seccion)
  ) WITHOUT ROWID;
  CREATE TABLE section_daily (
    dia INTEGER NOT NULL,
    seccion TEXT NOT NULL,
    vistas INTEGER NOT NULL,
    ms INTEGER NOT NULL,
    PRIMARY KEY (dia, seccion)
  ) WITHOUT ROWID;
  `,
];

/** Ejecuta `fn` dentro de una transacción: todo o nada. */
export function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch { /* la transacción ya estaba cerrada */ }
    throw err;
  }
}

function migrate(db) {
  const { user_version: current } = db.prepare('PRAGMA user_version').get();
  if (current > MIGRATIONS.length) {
    throw new Error(`La base de datos es de una versión más nueva (${current}) que este código (${MIGRATIONS.length}).`);
  }
  for (let v = current; v < MIGRATIONS.length; v += 1) {
    transaction(db, () => {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
}

/** Minúsculas y sin acentos, para que "perez" encuentre "Pérez". */
export function foldText(value) {
  return String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

/** Abre (o crea) la base de datos y la deja en la última versión del esquema. */
export function openDatabase(file = DEFAULT_DB_PATH) {
  const inMemory = file === ':memory:';
  if (!inMemory) mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const db = new DatabaseSync(file);
  try {
    db.exec(`
      PRAGMA busy_timeout = 5000;
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA foreign_keys = ON;
      PRAGMA secure_delete = ON;
      PRAGMA cache_size = -16000;
      PRAGMA journal_size_limit = 8388608;
    `);
    migrate(db);
    db.function('sin_acentos', { deterministic: true }, foldText);
  } catch (err) {
    db.close();
    throw err;
  }
  if (!inMemory) {
    try { chmodSync(file, 0o600); } catch { /* sistemas sin permisos POSIX */ }
  }
  return db;
}

export function getSetting(db, key) {
  return db.prepare('SELECT valor FROM settings WHERE clave = ?').get(key)?.valor ?? '';
}

export function setSetting(db, key, value, now = Date.now()) {
  if (!value) {
    db.prepare('DELETE FROM settings WHERE clave = ?').run(key);
    return;
  }
  db.prepare(`INSERT INTO settings (clave, valor, actualizado_en) VALUES (?, ?, ?)
    ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor, actualizado_en = excluded.actualizado_en`).run(key, value, now);
}
