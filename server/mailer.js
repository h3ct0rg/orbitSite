import nodemailer from 'nodemailer';
import { OPTIONS } from '../public/assets/js/validation.js';
import { escapeHtml, renderContactEmail, ORBIT_CID, ORBIT_PNG_PATH, formatReceivedAt } from './email-template.js';

export { escapeHtml };

const HEADER_UNSAFE_RE = new RegExp(`[\x00-\x1F\x7F${String.fromCharCode(0x2028, 0x2029)}]+`, 'g');

/** Elimina CR/LF y caracteres de control de un valor que irá en una cabecera. */
export function headerSafe(value) {
  return String(value ?? '').replace(HEADER_UNSAFE_RE, ' ').trim();
}

export function createTransportFromEnv(env = process.env) {
  const port = Number(env.SMTP_PORT || 465);
  const secure = env.SMTP_SECURE ? env.SMTP_SECURE === 'true' : port === 465;
  return nodemailer.createTransport({
    host: env.SMTP_HOST,
    port,
    secure,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
}

/** Construye el mensaje a partir de datos YA validados. */
export function buildContactMail(data, env = process.env, receivedAt = new Date()) {
  const label = (group, value) => (value ? OPTIONS[group][value] || value : 'No indicado');
  const fromName = headerSafe(env.MAIL_FROM_NAME || 'Orby Technologic');
  const fromAddress = headerSafe(env.SMTP_USER);
  const to = headerSafe(env.CONTACT_TO || env.SMTP_USER);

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
    from: { name: fromName, address: fromAddress },
    to,
    replyTo: { name: headerSafe(data.nombre), address: headerSafe(data.email) },
    subject: headerSafe(`Nueva consulta: ${label('tipo', data.tipo)} · ${data.nombre}`),
    text,
    html,
    attachments: [{ filename: 'orbit.png', path: ORBIT_PNG_PATH, cid: ORBIT_CID, contentType: 'image/png', contentDisposition: 'inline' }],
  };
}
