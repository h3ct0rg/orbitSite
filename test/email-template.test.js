import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { validateContact } from '../public/assets/js/validation.js';
import { buildContactMail } from '../server/mailer.js';
import { ORBIT_CID, REPLY_SUBJECT, mailtoHref } from '../server/email-template.js';

const valid = () => ({
  nombre: 'Ana Pérez', email: 'ana@empresa.com', empresa: 'Empresa SA', tipo: 'mvp', presupuesto: 'medio',
  plazo: '1-3-meses', mensaje: 'Necesitamos un portal para que los clientes sigan sus pedidos.', consentimiento: true,
});
const ENV = { SMTP_USER: 'bot@orby.test', CONTACT_TO: 'inbox@orby.test' };
const WHEN = new Date('2026-10-26T20:30:00Z');
const build = (over = {}) => {
  const r = validateContact({ ...valid(), ...over });
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  return buildContactMail(r.data, ENV, WHEN);
};

test('plantilla: escapa HTML malicioso en nombre y mensaje', () => {
  const mail = build({
    nombre: 'Eve <img src=x onerror=alert(1)>',
    mensaje: '<script>alert("x")</script>\n<a href="javascript:evil()">clic</a> & más texto',
  });
  assert.doesNotMatch(mail.html, /<script/i);
  assert.doesNotMatch(mail.html, /<img src=x/i);
  assert.doesNotMatch(mail.html, /href="javascript:/i);
  assert.match(mail.html, /Nueva consulta de Eve &lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(mail.html, /Responder a Eve &lt;img/);
  assert.match(mail.html, /&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt;/);
  assert.match(mail.html, /&amp; más texto/);
  // La versión texto conserva el contenido literal
  assert.match(mail.text, /<script>alert\("x"\)<\/script>/);
});

test('plantilla: Orbit embebido como attachment CID PNG', () => {
  const mail = build();
  const att = mail.attachments.find((a) => a.cid === ORBIT_CID);
  assert.ok(att, 'falta el adjunto con cid');
  assert.equal(att.contentType, 'image/png');
  assert.ok(existsSync(att.path), `no existe ${att.path}`);
  assert.match(mail.html, new RegExp(`src="cid:${ORBIT_CID}"`));
  assert.doesNotMatch(mail.html, /<svg/i);
});

test('plantilla: botón mailto con asunto codificado y replyTo intacto', () => {
  const mail = build();
  const subj = encodeURIComponent(REPLY_SUBJECT);
  assert.match(mail.html, new RegExp(`href="mailto:ana@empresa\\.com\\?subject=${subj}"[^>]*>Responder a Ana Pérez</a>`));
  assert.match(mail.html, /href="mailto:ana@empresa\.com"/);
  assert.deepEqual(mail.replyTo, { name: 'Ana Pérez', address: 'ana@empresa.com' });
  assert.match(mail.text, /Mensaje:/);
});

test('plantilla: chips, preheader, pie y fecha America/La_Paz', () => {
  const mail = build({ presupuesto: '', plazo: '' });
  assert.match(mail.html, /MVP o producto digital/);
  assert.match(mail.html, /Presupuesto:<\/span> <strong[^>]*>No indicado/);
  assert.match(mail.html, /display:none;max-height:0/);
  assert.match(mail.html, /aviso de privacidad/);
  assert.match(mail.html, /16:30/); // 20:30 UTC = 16:30 en La Paz (UTC-4)
  assert.match(mail.html, /max-width:600px/);
  assert.doesNotMatch(mail.html, /display:\s*(flex|grid)|backdrop-filter|var\(--/);
});

test('mailtoHref: codifica caracteres especiales del correo y escapa el atributo', () => {
  assert.equal(mailtoHref('a&b?c@d.com', 'Re: x'), 'mailto:a%26b%3Fc@d.com?subject=Re%3A%20x');
});
