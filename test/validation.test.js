import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateContact, validateField, MESSAGES } from '../public/assets/js/validation.js';
import { buildContactMail, escapeHtml, headerSafe } from '../server/mailer.js';

export const valid = () => ({
  nombre: 'Ana Pérez',
  email: 'ana@empresa.com',
  empresa: 'Empresa SA',
  tipo: 'mvp',
  presupuesto: 'medio',
  plazo: '1-3-meses',
  mensaje: 'Necesitamos un portal para que los clientes sigan sus pedidos.',
  consentimiento: true,
});

test('acepta un formulario válido y normaliza los datos', () => {
  const r = validateContact({ ...valid(), nombre: '  Ana Pérez  ' });
  assert.equal(r.ok, true);
  assert.equal(r.data.nombre, 'Ana Pérez');
  assert.equal(r.data.consentimiento, true);
});

test('opcionales vacíos son válidos', () => {
  const r = validateContact({ ...valid(), empresa: '', presupuesto: '', plazo: '' });
  assert.equal(r.ok, true);
});

test('formulario vacío devuelve los mensajes de campos obligatorios', () => {
  const r = validateContact({});
  assert.equal(r.ok, false);
  assert.deepEqual(r.errors, {
    nombre: MESSAGES.nombreEmpty,
    email: MESSAGES.emailEmpty,
    tipo: MESSAGES.tipoEmpty,
    mensaje: MESSAGES.mensajeEmpty,
    consentimiento: MESSAGES.consentimiento,
  });
});

test('reglas de longitud y formato', () => {
  assert.equal(validateField('nombre', 'A'), MESSAGES.nombreLength);
  assert.equal(validateField('nombre', 'x'.repeat(81)), MESSAGES.nombreLength);
  assert.equal(validateField('email', 'ana@empresa'), MESSAGES.emailFormat);
  assert.equal(validateField('email', `${'a'.repeat(250)}@b.co`), MESSAGES.emailFormat);
  assert.equal(validateField('empresa', 'x'.repeat(101)), MESSAGES.empresaLength);
  assert.equal(validateField('mensaje', 'corto'), MESSAGES.mensajeShort);
  assert.equal(validateField('mensaje', 'x'.repeat(2001)), MESSAGES.mensajeLong);
  assert.equal(validateField('mensaje', 'línea uno\nlínea dos con detalle'), '');
});

test('listas blancas de selects', () => {
  assert.equal(validateField('tipo', 'hackeo'), MESSAGES.optionInvalid);
  assert.equal(validateField('presupuesto', '1000000'), MESSAGES.optionInvalid);
  assert.equal(validateField('plazo', 'ayer'), MESSAGES.optionInvalid);
  assert.equal(validateField('tipo', 'toString'), MESSAGES.optionInvalid);
});

test('consentimiento acepta true / "on" y rechaza falso', () => {
  assert.equal(validateField('consentimiento', 'on'), '');
  assert.equal(validateField('consentimiento', true), '');
  assert.equal(validateField('consentimiento', false), MESSAGES.consentimiento);
  assert.equal(validateField('consentimiento', undefined), MESSAGES.consentimiento);
});

test('rechaza CR/LF en campos de cabecera (inyección de encabezados)', () => {
  assert.equal(validateField('nombre', 'Ana\r\nBcc: x@y.com'), MESSAGES.singleLine);
  assert.equal(validateField('email', 'ana@empresa.com\r\nBcc: x@y.com'), MESSAGES.emailFormat);
  assert.equal(validateField('empresa', 'Acme\nX'), MESSAGES.singleLine);
});

test('rechaza tipos no string', () => {
  const r = validateContact({ ...valid(), nombre: ['Ana', 'B'], email: { a: 1 }, tipo: ['mvp'] });
  assert.equal(r.ok, false);
  assert.ok(r.errors.nombre && r.errors.email && r.errors.tipo);
});

test('escapeHtml y headerSafe', () => {
  assert.equal(escapeHtml('<b a="1">&\'</b>'), '&lt;b a=&quot;1&quot;&gt;&amp;&#39;&lt;/b&gt;');
  assert.equal(headerSafe('a\r\nBcc: b'), 'a Bcc: b');
});

test('buildContactMail: replyTo del visitante, sin CR/LF en cabeceras, HTML escapado', () => {
  const data = validateContact({ ...valid(), mensaje: '<script>alert(1)</script> necesito ayuda con mi sistema' }).data;
  const mail = buildContactMail(data, { SMTP_USER: 'bot@orby.test', CONTACT_TO: 'inbox@orby.test', MAIL_FROM_NAME: 'Orby Technologic' });
  assert.deepEqual(mail.replyTo, { name: 'Ana Pérez', address: 'ana@empresa.com' });
  assert.equal(mail.to, 'inbox@orby.test');
  assert.deepEqual(mail.from, { name: 'Orby Technologic', address: 'bot@orby.test' });
  assert.doesNotMatch(mail.subject, /[\r\n]/);
  assert.match(mail.html, /&lt;script&gt;/);
  assert.doesNotMatch(mail.html, /<script>/);
});

test('buildContactMail: CONTACT_TO vacío usa SMTP_USER', () => {
  const data = validateContact(valid()).data;
  const mail = buildContactMail(data, { SMTP_USER: 'bot@orby.test', CONTACT_TO: '' });
  assert.equal(mail.to, 'bot@orby.test');
});
