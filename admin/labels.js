// Textos y formatos del panel, en lenguaje llano y con las convenciones de Bolivia.
import { OPTIONS } from '/assets/js/validation.js';

const TZ = 'America/La_Paz';
const number = new Intl.NumberFormat('es-BO', { useGrouping: 'always' });
const decimal = new Intl.NumberFormat('es-BO', { maximumFractionDigits: 1 });
export const num = (n) => number.format(n);
export const dec = (n) => decimal.format(n);
export const percent = (part, total) => (total ? `${decimal.format((part / total) * 100)} %` : '0 %');
export const plural = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;

export function duration(ms) {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  return s % 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s / 60} min`;
}

const dateTime = new Intl.DateTimeFormat('es-BO', { timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
const shortDate = new Intl.DateTimeFormat('es-BO', { timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
export const fullDate = (ts) => dateTime.format(ts);
export const listDate = (ts) => shortDate.format(ts);

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** '2026-12-24' → '24 dic'; '2026-12' → 'dic 2026'; '14:00' se deja igual. */
export function slotLabel(key, withYear = false) {
  const [y, m, d] = key.split('-');
  if (!m) return key;
  if (!d) return `${MONTHS[m - 1]} ${y}`;
  return `${Number(d)} ${MONTHS[m - 1]}${withYear ? ` ${y}` : ''}`;
}

export const DAYS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
export const SECTIONS = {
  inicio: 'Portada', proyectos: 'Proyectos', servicios: 'Servicios', proceso: 'Cómo trabajamos',
  nosotros: 'Nosotros', faq: 'Preguntas frecuentes', contacto: 'Contacto',
};
export const PROJECTS = { savio: 'SavioBocatto', greenvibe: 'Green Vibe', lita: 'Lita Boutique', simba: 'Simba' };
export const DEVICES = { movil: 'Celular', computadora: 'Computadora', tablet: 'Tablet' };
export const PAGES = { '/': 'Página principal', '/privacidad': 'Aviso de privacidad' };

const BUTTONS = {
  hero: '“Hablemos” de la portada', 'hero-proyectos': '“Ver proyectos reales”',
  header: '“Hablemos” de la barra superior', nav: '“Hablemos” del menú',
  proyectos: '“Hablemos” bajo los proyectos', nosotros: '“Cuéntanos qué necesitas”',
  faq: '“Escríbenos” en preguntas', footer: '“Hablemos” del pie de página',
  'canal-email': 'Correo', 'canal-phone': 'Teléfono', 'canal-whatsapp': 'WhatsApp', 'canal-linkedin': 'LinkedIn',
  'canal-instagram': 'Instagram', 'canal-facebook': 'Facebook', 'canal-x': 'X',
};
export function buttonLabel(name) {
  if (Object.hasOwn(BUTTONS, name)) return BUTTONS[name];
  const service = name.startsWith('servicio-') && OPTIONS.tipo[name.slice('servicio-'.length)];
  return service ? `Servicio: ${service}` : name;
}

/** 'America/Argentina/Buenos_Aires' → 'Buenos Aires'. */
export function zoneLabel(zone) {
  if (zone === 'America/La_Paz') return 'Bolivia (La Paz)';
  return zone ? zone.split('/').pop().replace(/_/g, ' ') : 'Sin datos';
}
export const optionLabel = (group, value) => (value ? OPTIONS[group][value] || value : 'No indicado');

export const STATES = { nueva: 'Nueva', atendida: 'Atendida', archivada: 'Archivada' };

const CONNECTION_CODES = ['ETIMEDOUT', 'ECONNREFUSED', 'ECONNECTION', 'ECONNRESET', 'ESOCKET', 'EDNS', 'ETLS', 'ENETUNREACH', 'EHOSTUNREACH'];
/** Explica un código técnico de correo a quien no es técnico. */
export function mailErrorText(code) {
  const kind = String(code).split(' ')[0];
  if (kind === 'EAUTH') return 'Tu proveedor de correo rechazó el usuario o la contraseña de envío. Hay que revisarlos en el servidor.';
  if (CONNECTION_CODES.includes(kind)) return 'El servidor no logró conectarse con tu proveedor de correo. Suele ser temporal.';
  if (kind === 'EENVELOPE') return 'El proveedor de correo no aceptó la dirección de destino. Revísala en Ajustes.';
  if (kind === 'EINTERRUPTED') return 'El servidor se reinició mientras se enviaba.';
  return 'El correo no se pudo enviar.';
}
