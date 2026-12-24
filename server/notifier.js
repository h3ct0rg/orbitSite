// Avisos por correo: a quién se envían, envío en segundo plano y espera ordenada al apagar.
import { validateField } from '../public/assets/js/validation.js';
import { getSetting, setSetting } from './db.js';
import { buildContactMail, buildTestMail } from './mailer.js';

const SETTING = 'destinatarios';
export const MAX_RECIPIENTS = 5;

/** Valida una lista de correos separados por coma. Vacío = volver al predeterminado del servidor. */
export function parseRecipients(raw) {
  if (typeof raw !== 'string') return { ok: false, error: 'Escribe uno o varios correos separados por coma.' };
  if (/[\r\n\u2028\u2029]/.test(raw)) return { ok: false, error: 'Escribe los correos en una sola línea, separados por coma.' };
  const list = [...new Set(raw.split(',').map((s) => s.trim()).filter(Boolean))];
  if (list.length > MAX_RECIPIENTS) return { ok: false, error: `Puedes poner como máximo ${MAX_RECIPIENTS} correos.` };
  const bad = list.find((email) => validateField('email', email));
  if (bad) return { ok: false, error: `Revisa este correo: ${bad.slice(0, 80)}` };
  return { ok: true, list };
}

/** Código técnico corto y sin datos personales, p. ej. "EAUTH 535". */
export function mailErrorCode(err) {
  const code = /^[A-Z][A-Z0-9_]{1,30}$/.test(String(err?.code)) ? err.code : 'EUNKNOWN';
  return Number.isInteger(err?.responseCode) ? `${code} ${err.responseCode}` : code;
}

export function createNotifier({ transport, db, contacts, env, log }) {
  const inFlight = new Map(); // id de consulta -> promesa

  function recipients() {
    let saved = '';
    try { saved = db ? getSetting(db, SETTING) : ''; } catch { /* sin BD: predeterminado */ }
    return saved || env.CONTACT_TO || env.SMTP_USER || '';
  }

  const send = async (data, receivedAt) =>
    transport.sendMail(buildContactMail(data, { ...env, CONTACT_TO: recipients() }, receivedAt));

  async function deliver(id, data, receivedAt) {
    let correo = 'enviado';
    let error = '';
    try {
      await send(data, receivedAt);
      log.info('sent', { tipo: data.tipo });
    } catch (err) {
      correo = 'fallido';
      error = mailErrorCode(err);
      log.error('send_failed', { code: err?.code, responseCode: err?.responseCode });
    }
    try {
      contacts.setMail(id, correo, error);
    } catch (err) {
      log.error('mail_status_failed', { code: err?.code });
    }
    return { correo, error };
  }

  return {
    /** Envío directo (sin registro), para cuando la base de datos no está disponible. */
    send,
    isSending: (id) => inFlight.has(id),
    /** Envía el aviso de una consulta guardada y anota el resultado. Nunca rechaza. */
    notify(id, data, receivedAt = new Date()) {
      const job = deliver(id, data, receivedAt).finally(() => inFlight.delete(id));
      inFlight.set(id, job);
      return job;
    },
    async sendTest() {
      await transport.sendMail(buildTestMail({ ...env, CONTACT_TO: recipients() }));
    },
    settings() {
      return { destinatarios: getSetting(db, SETTING), efectivo: recipients(), maximo: MAX_RECIPIENTS };
    },
    saveRecipients: (list) => setSetting(db, SETTING, list.join(', ')),
    /** Espera los correos en curso, como mucho `ms`. */
    async drain(ms = 10_000) {
      if (!inFlight.size) return true;
      let timer;
      const timeout = new Promise((resolve) => { timer = setTimeout(resolve, ms, false); });
      const done = await Promise.race([Promise.all(inFlight.values()).then(() => true), timeout]);
      clearTimeout(timer);
      return done;
    },
  };
}
