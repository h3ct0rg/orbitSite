/**
 * Plantilla HTML (email-safe) del aviso de nueva consulta.
 * Tablas + CSS inline, sin flex/grid/variables/backdrop-filter; ancho 600px fluido.
 * Tokens: 01-ux-v2 (lavanda #F4F5FB, tarjeta blanca, índigo #4338CA, texto #1E1B3A/#3F4561/#525A70).
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const ORBIT_CID = 'orbit@orbytechnologic';
export const ORBIT_PNG_PATH = path.join(__dirname, 'assets', 'orbit-email.png');
export const REPLY_SUBJECT = 'Re: tu consulta a Orby Technologic';

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** href mailto seguro: correo ya validado, codificado (conserva @) y escapado para el atributo. */
export function mailtoHref(email, subject) {
  const addr = encodeURIComponent(String(email ?? '')).replace(/%40/g, '@');
  const query = subject ? `?subject=${encodeURIComponent(subject)}` : '';
  return escapeHtml(`mailto:${addr}${query}`);
}

export function formatReceivedAt(date = new Date()) {
  return new Intl.DateTimeFormat('es-BO', {
    timeZone: 'America/La_Paz',
    day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(date);
}

const FONT = "font-family:Arial,Helvetica,sans-serif;";
const C = { bg: '#F4F5FB', text: '#1E1B3A', text2: '#3F4561', text3: '#525A70', primary: '#4338CA', secondary: '#6D28D9', border: '#E3E6F4' };

const chip = (label, value, muted) =>
  `<span style="display:inline-block;margin:0 6px 8px 0;padding:6px 12px;border-radius:999px;background-color:${muted ? '#F3F4F8' : '#EEF2FF'};border:1px solid ${muted ? '#DDE0EA' : '#C7D2FE'};${FONT}font-size:13px;line-height:18px;color:${muted ? C.text3 : '#3730A3'};">` +
  `<span style="color:${C.text3};">${escapeHtml(label)}:</span> <strong style="font-weight:bold;">${escapeHtml(value)}</strong></span>`;

const row = (label, valueHtml, last) =>
  `<tr><td valign="top" width="96" style="padding:10px 12px 10px 0;${last ? '' : `border-bottom:1px solid ${C.border};`}${FONT}font-size:12px;line-height:20px;letter-spacing:.04em;text-transform:uppercase;color:${C.text3};">${escapeHtml(label)}</td>` +
  `<td valign="top" style="padding:10px 0;${last ? '' : `border-bottom:1px solid ${C.border};`}${FONT}font-size:15px;line-height:20px;color:${C.text};word-break:break-word;">${valueHtml}</td></tr>`;

/**
 * @param {object} v  valores YA validados (sin escapar): nombre, email, empresa, tipo, presupuesto, plazo, mensaje
 *                    (tipo/presupuesto/plazo como etiquetas legibles o '' si no se indicaron)
 * @param {Date} [receivedAt]
 */
export function renderContactEmail(v, receivedAt = new Date()) {
  const nombre = escapeHtml(v.nombre);
  const when = escapeHtml(formatReceivedAt(receivedAt));
  const snippet = String(v.mensaje ?? '').replace(/\s+/g, ' ').trim();
  const preheader = escapeHtml(`${v.nombre} · ${v.tipo || 'Consulta'} — ${snippet.length > 90 ? `${snippet.slice(0, 90)}…` : snippet}`);
  const empresa = v.empresa
    ? escapeHtml(v.empresa)
    : `<span style="color:${C.text3};font-style:italic;">No indicada</span>`;

  return `<!doctype html>
<html lang="es" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>Nueva consulta de ${nombre}</title>
<style>
  @media only screen and (max-width:620px){
    .px{padding-left:20px!important;padding-right:20px!important}
    .h1{font-size:21px!important;line-height:27px!important}
    .orb{width:64px!important;height:auto!important}
    .btn a{display:block!important}
  }
</style>
</head>
<body style="margin:0;padding:0;background-color:${C.bg};-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:${C.bg};">${preheader}${'&#8203;&zwnj;&nbsp;'.repeat(40)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.bg}" style="background-color:${C.bg};">
<tr><td align="center" style="padding:28px 12px;">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;">
  <tr><td style="background-color:#FFFFFF;border:1px solid ${C.border};border-radius:20px;box-shadow:0 8px 24px rgba(67,56,202,.08);">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
    <!-- Cabecera -->
    <tr><td class="px" bgcolor="#ECE9FE" style="padding:24px 32px;border-radius:20px 20px 0 0;background-color:#ECE9FE;background-image:linear-gradient(135deg,#E0E7FF 0%,#EDE9FE 55%,#DCFCE7 100%);">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
        <td width="88" valign="bottom" style="padding-right:16px;"><img class="orb" src="cid:${ORBIT_CID}" width="80" height="94" alt="Orbit, la mascota de Orby Technologic" style="display:block;border:0;outline:none;width:80px;height:94px;"></td>
        <td valign="middle">
          <p style="margin:0 0 6px;${FONT}font-size:12px;line-height:16px;font-weight:bold;letter-spacing:.08em;text-transform:uppercase;color:${C.secondary};">Orby Technologic</p>
          <h1 class="h1" style="margin:0;${FONT}font-size:24px;line-height:30px;font-weight:bold;color:${C.text};word-break:break-word;">Nueva consulta de ${nombre}</h1>
          <p style="margin:6px 0 0;${FONT}font-size:13px;line-height:18px;color:${C.text2};">Desde el formulario de la landing</p>
        </td>
      </tr></table>
    </td></tr>
    <!-- Chips -->
    <tr><td class="px" style="padding:22px 32px 6px;">
      ${chip('Tipo', v.tipo || 'No indicado', !v.tipo)}${chip('Presupuesto', v.presupuesto || 'No indicado', !v.presupuesto)}${chip('Plazo', v.plazo || 'No indicado', !v.plazo)}
    </td></tr>
    <!-- Datos -->
    <tr><td class="px" style="padding:4px 32px 8px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
        ${row('Nombre', nombre)}
        ${row('Correo', `<a href="${mailtoHref(v.email)}" style="color:${C.primary};text-decoration:underline;">${escapeHtml(v.email)}</a>`)}
        ${row('Empresa', empresa, true)}
      </table>
    </td></tr>
    <!-- Mensaje -->
    <tr><td class="px" style="padding:16px 32px 8px;">
      <p style="margin:0 0 8px;${FONT}font-size:12px;line-height:16px;letter-spacing:.04em;text-transform:uppercase;color:${C.text3};">Mensaje</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
        <td bgcolor="#F7F6FF" style="padding:16px 18px;background-color:#F7F6FF;border-left:4px solid ${C.primary};border-radius:0 12px 12px 0;${FONT}font-size:15px;line-height:24px;color:${C.text2};white-space:pre-wrap;word-break:break-word;">${escapeHtml(v.mensaje)}</td>
      </tr></table>
    </td></tr>
    <!-- CTA -->
    <tr><td class="px" align="left" style="padding:24px 32px 32px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" class="btn"><tr>
        <td bgcolor="${C.primary}" align="center" style="border-radius:12px;background-color:${C.primary};box-shadow:0 8px 24px rgba(67,56,202,.32);">
          <a href="${mailtoHref(v.email, REPLY_SUBJECT)}" style="display:inline-block;padding:14px 28px;${FONT}font-size:16px;line-height:20px;font-weight:bold;color:#FFFFFF;text-decoration:none;border-radius:12px;">Responder a ${nombre}</a>
        </td>
      </tr></table>
      <p style="margin:12px 0 0;${FONT}font-size:13px;line-height:18px;color:${C.text3};">También puedes usar «Responder» en tu cliente de correo: va directo al visitante.</p>
    </td></tr>
    </table>
  </td></tr>
  <!-- Pie -->
  <tr><td class="px" style="padding:20px 32px 0;${FONT}font-size:12px;line-height:18px;color:${C.text3};text-align:center;">
    <p style="margin:0 0 6px;">El visitante aceptó el aviso de privacidad al enviar el formulario. Usa estos datos solo para responder a su consulta.</p>
    <p style="margin:0;">Recibido el ${when} (hora de Bolivia)</p>
  </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;
}
