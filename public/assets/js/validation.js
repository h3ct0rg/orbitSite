// Reglas de validación del formulario de contacto.
// Módulo compartido: lo usa el navegador (main.js) y el servidor (server/app.js),
// así cliente y servidor aplican exactamente las mismas reglas y mensajes.

export const OPTIONS = Object.freeze({
  tipo: Object.freeze({
    'software-a-medida': 'Software a medida',
    mvp: 'MVP o producto digital',
    modernizacion: 'Modernización o mantenimiento',
    integraciones: 'Integraciones y APIs',
    automatizacion: 'Automatización de procesos',
    consultoria: 'Consultoría y arquitectura',
    otro: 'Otro / aún no lo sé',
  }),
  presupuesto: Object.freeze({
    'por-definir': 'Aún no lo tengo definido',
    acotado: 'Acotado (prototipo o mejora puntual)',
    medio: 'Medio (producto o sistema inicial)',
    amplio: 'Amplio (plataforma o varios módulos)',
  }),
  plazo: Object.freeze({
    urgente: 'Lo antes posible',
    '1-3-meses': 'En 1 a 3 meses',
    '3-6-meses': 'En 3 a 6 meses',
    'mas-6-meses': 'En más de 6 meses',
  }),
});

export const LIMITS = Object.freeze({
  nombre: { min: 2, max: 80 },
  email: { max: 254 },
  empresa: { max: 100 },
  mensaje: { min: 20, max: 2000 },
});

export const MESSAGES = Object.freeze({
  nombreEmpty: 'Escribe tu nombre.',
  nombreLength: 'El nombre debe tener entre 2 y 80 caracteres.',
  emailEmpty: 'Escribe tu correo electrónico.',
  emailFormat: 'Revisa el correo: debe tener el formato nombre@dominio.com.',
  empresaLength: 'El nombre de la empresa no puede superar los 100 caracteres.',
  tipoEmpty: 'Selecciona el tipo de proyecto.',
  optionInvalid: 'Selecciona una opción de la lista.',
  mensajeEmpty: 'Cuéntanos brevemente qué necesitas.',
  mensajeShort: 'Agrega un poco más de detalle (mínimo 20 caracteres).',
  mensajeLong: 'El mensaje no puede superar los 2000 caracteres.',
  consentimiento: 'Necesitamos tu autorización para responder a tu consulta.',
  singleLine: 'Este campo no puede contener saltos de línea.',
  mensajeChars: 'El mensaje contiene caracteres no permitidos.',
});

export const FIELDS = ['nombre', 'email', 'empresa', 'tipo', 'presupuesto', 'plazo', 'mensaje', 'consentimiento'];

// Excluye < > , ; " ( ) [ ] \ para que la dirección sea segura como Reply-To.
const EMAIL_RE = /^[^\s@<>,;"()[\]\\]+@[^\s@<>,;"()[\]\\]+\.[^\s@<>,;"()[\]\\]{2,}$/;
// CR, LF y demás caracteres de control (excepto tab) no se admiten en campos de una línea.
// eslint-disable-next-line no-control-regex
const LINE_SEPARATORS = String.fromCharCode(0x2028, 0x2029);
const CONTROL_RE = new RegExp(`[\x00-\x08\x0A-\x1F\x7F${LINE_SEPARATORS}]`);
// En el mensaje se permiten saltos de línea y tab, pero no otros caracteres de control.
// eslint-disable-next-line no-control-regex
const MSG_CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

function str(value) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') return null; // tipo no admitido (array, objeto, número)
  return value.trim();
}

export function isConsentGiven(value) {
  return value === true || value === 'true' || value === 'on' || value === '1';
}

/** Valida un solo campo. Devuelve el mensaje de error o '' si es válido. */
export function validateField(name, raw) {
  if (name === 'consentimiento') return isConsentGiven(raw) ? '' : MESSAGES.consentimiento;

  const value = str(raw);
  switch (name) {
    case 'nombre':
      if (value === null) return MESSAGES.nombreLength;
      if (!value) return MESSAGES.nombreEmpty;
      if (CONTROL_RE.test(value)) return MESSAGES.singleLine;
      if (value.length < LIMITS.nombre.min || value.length > LIMITS.nombre.max) return MESSAGES.nombreLength;
      return '';
    case 'email':
      if (value === null) return MESSAGES.emailFormat;
      if (!value) return MESSAGES.emailEmpty;
      if (CONTROL_RE.test(value) || value.length > LIMITS.email.max || !EMAIL_RE.test(value)) return MESSAGES.emailFormat;
      return '';
    case 'empresa':
      if (value === null) return MESSAGES.empresaLength;
      if (CONTROL_RE.test(value)) return MESSAGES.singleLine;
      if (value.length > LIMITS.empresa.max) return MESSAGES.empresaLength;
      return '';
    case 'tipo':
      if (!value) return MESSAGES.tipoEmpty;
      return has(OPTIONS.tipo, value) ? '' : MESSAGES.optionInvalid;
    case 'presupuesto':
    case 'plazo':
      if (value === null) return MESSAGES.optionInvalid;
      if (!value) return '';
      return has(OPTIONS[name], value) ? '' : MESSAGES.optionInvalid;
    case 'mensaje':
      if (value === null) return MESSAGES.mensajeEmpty;
      if (!value) return MESSAGES.mensajeEmpty;
      if (value.length < LIMITS.mensaje.min) return MESSAGES.mensajeShort;
      if (value.length > LIMITS.mensaje.max) return MESSAGES.mensajeLong;
      if (MSG_CONTROL_RE.test(value)) return MESSAGES.mensajeChars;
      return '';
    default:
      return '';
  }
}

/**
 * Valida el formulario completo.
 * @returns {{ ok: boolean, errors: Record<string,string>, data: object|null }}
 */
export function validateContact(input) {
  const body = input && typeof input === 'object' ? input : {};
  const errors = {};
  for (const name of FIELDS) {
    const msg = validateField(name, body[name]);
    if (msg) errors[name] = msg;
  }
  if (Object.keys(errors).length) return { ok: false, errors, data: null };

  const data = {
    nombre: str(body.nombre),
    email: str(body.email),
    empresa: str(body.empresa) || '',
    tipo: str(body.tipo),
    presupuesto: str(body.presupuesto) || '',
    plazo: str(body.plazo) || '',
    mensaje: str(body.mensaje).replace(/\r\n?/g, '\n'),
    consentimiento: true,
  };
  return { ok: true, errors: {}, data };
}
