import { PassThrough } from 'node:stream';
import nodemailer from 'nodemailer';
import { OPTIONS } from '../public/assets/js/validation.js';
import { escapeHtml, renderContactEmail, ORBIT_CID, ORBIT_PNG_PATH, formatReceivedAt } from './email-template.js';

export { escapeHtml };

const HEADER_UNSAFE_RE = new RegExp(`[\x00-\x1F\x7F${String.fromCharCode(0x2028, 0x2029)}]+`, 'g');

/** Elimina CR/LF y caracteres de control de un valor que irá en una cabecera. */
export function headerSafe(value) {
  return String(value ?? '').replace(HEADER_UNSAFE_RE, ' ').trim();
}

// Fallos de red previos a entregar el mensaje: solo estos permiten probar el puerto alternativo.
const CONNECTION_ERRORS = new Set([
  'ETIMEDOUT', 'ECONNREFUSED', 'ECONNECTION', 'ECONNRESET', 'ESOCKET', 'EDNS', 'ENETUNREACH', 'EHOSTUNREACH',
]);

function buildTransport(env, port, secure, timeouts) {
  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port,
    secure,
    requireTLS: !secure, // sin TLS directo se exige STARTTLS: la clave nunca viaja en claro
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
    ...timeouts,
  });
  // nodemailer abre el cuerpo del mensaje justo al empezar a transmitirlo, ya autenticado.
  // Desde ahí no se reintenta por otro puerto: el correo podría llegar dos veces.
  transport.use('stream', (mail, done) => {
    mail.message.transform(() => {
      mail.data.onTransmit?.();
      return new PassThrough();
    });
    done();
  });
  return transport;
}

/** Transporte SMTP; con SMTP_FALLBACK_PORT reintenta por ese puerto si no se pudo conectar. */
export function createTransportFromEnv(env = process.env, timeouts = {}) {
  const port = Number(env.SMTP_PORT || 465);
  const secure = env.SMTP_SECURE ? env.SMTP_SECURE === 'true' : port === 465;
  const primary = buildTransport(env, port, secure, timeouts);

  const fallbackPort = Number(env.SMTP_FALLBACK_PORT || 0);
  if (!Number.isInteger(fallbackPort) || fallbackPort < 1 || fallbackPort > 65535 || fallbackPort === port) return primary;
  const fallback = buildTransport(env, fallbackPort, fallbackPort === 465, timeouts);

  return {
    async sendMail(message) {
      let transmitted = false;
      try {
        return await primary.sendMail({ ...message, onTransmit: () => { transmitted = true; } });
      } catch (err) {
        if (transmitted || !CONNECTION_ERRORS.has(err?.code)) throw err;
        console.warn('[mail] sin conexión por el puerto principal; se usa el alternativo', { code: err.code, port: fallbackPort });
        return fallback.sendMail(message);
      }
    },
  };
}

const sender = (env) => ({ name: headerSafe(env.MAIL_FROM_NAME || 'Orby Technologic'), address: headerSafe(env.SMTP_USER) });
const receiver = (env) => headerSafe(env.CONTACT_TO || env.SMTP_USER);

/** Correo del botón "Enviar correo de prueba" del panel. */
export function buildTestMail(env = process.env, now = new Date()) {
  const text = `Este es un correo de prueba del panel de Orby Technologic.\n\nSi lo estás leyendo, los avisos de nuevas consultas llegan bien a esta dirección.\n\nEnviado el ${formatReceivedAt(now)} (hora de Bolivia)`;
  return { from: sender(env), to: receiver(env), subject: 'Correo de prueba · Orby Technologic', text };
}

/** Construye el mensaje a partir de datos YA validados. */
export function buildContactMail(data, env = process.env, receivedAt = new Date()) {
  const label = (group, value) => (value ? OPTIONS[group][value] || value : 'No indicado');

  const rows = [
    ['Nombre', data.nombre],
    ['Correo', data.email],
    ['Empresa', data.empresa || 'No indicada'],
    ['Tipo de proyecto', label('tipo', data.tipo)],
    ['Presupuesto', label('presupuesto', data.presupuesto)],
    ['Plazo', label('plazo', data.plazo)],
  ];

  const text = [
    'Nueva consulta desde la landing de Orby Technologic',
    '',
    ...rows.map(([k, v]) => `${k}: ${v}`),
    '',
    'Mensaje:',
    data.mensaje,
    '',
    'El visitante aceptó el aviso de privacidad. Responde a este correo para contestarle.',
    `Recibido el ${formatReceivedAt(receivedAt)} (hora de Bolivia)`,
  ].join('\n');

  const opt = (group, value) => (value ? OPTIONS[group][value] || value : '');
  const html = renderContactEmail({
    nombre: data.nombre,
    email: data.email,
    empresa: data.empresa,
    tipo: opt('tipo', data.tipo),
    presupuesto: opt('presupuesto', data.presupuesto),
    plazo: opt('plazo', data.plazo),
    mensaje: data.mensaje,
  }, receivedAt);

  return {
    from: sender(env),
    to: receiver(env),
    replyTo: { name: headerSafe(data.nombre), address: headerSafe(data.email) },
    subject: headerSafe(`Nueva consulta: ${label('tipo', data.tipo)} · ${data.nombre}`),
    text,
    html,
    attachments: [{ filename: 'orbit.png', path: ORBIT_PNG_PATH, cid: ORBIT_CID, contentType: 'image/png', contentDisposition: 'inline' }],
  };
}
