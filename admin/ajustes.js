// Ajustes: avisos por correo, contraseña y no contar las visitas propias.
import { api } from './api.js';
import { $, fieldError, toast, whileBusy } from './dom.js';
import { mailErrorText } from './labels.js';

const OPT_OUT_KEY = 'orby-no-contar'; // lo respeta /assets/js/analytics.js

/* ---------- Destinatarios ---------- */

function paintRecipients({ destinatarios, efectivo }) {
  $('#recipients').value = destinatarios;
  $('#recipients-current').textContent = destinatarios
    ? `Ahora los avisos llegan a: ${efectivo}`
    : `Aún no elegiste ninguno: llegan al correo predeterminado del servidor (${efectivo}).`;
}

export async function loadAjustes() {
  try {
    paintRecipients(await api('/ajustes'));
  } catch (err) {
    $('#recipients-current').textContent = `No pudimos leer tus ajustes. ${err.userMessage}`;
  }
}

/** Guarda lo escrito. Devuelve false (y muestra por qué) si no se pudo. */
async function saveRecipients() {
  const input = $('#recipients');
  fieldError(input);
  try {
    paintRecipients(await api('/ajustes', { method: 'PUT', body: { destinatarios: input.value } }));
    return true;
  } catch (err) {
    const message = err.data?.errors?.destinatarios;
    if (message) {
      fieldError(input, message);
      input.focus();
    } else toast(err.userMessage, 'error');
    return false;
  }
}

async function sendTest() {
  if (!(await saveRecipients())) return; // se prueba lo que está escrito
  try {
    await api('/ajustes/correo-prueba', { method: 'POST' });
    toast('Correo de prueba enviado. Si no aparece en tu bandeja, revisa la carpeta de spam.');
  } catch (err) {
    const { codigo } = err.data;
    toast(codigo ? `${mailErrorText(codigo)} (código ${codigo})` : err.userMessage, 'error');
  }
}

/* ---------- Contraseña ---------- */

function initPassword(changed) {
  const form = $('#password-form');
  const inputs = { actual: $('#pw-actual'), nueva: $('#pw-nueva'), repetir: $('#pw-repetir') };
  const names = Object.keys(inputs);
  const showErrors = (errors) => {
    names.forEach((name) => fieldError(inputs[name], errors[name]));
    const first = names.find((name) => errors[name]);
    if (first) inputs[first].focus();
  };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    showErrors({});
    whileBusy($('#password-save'), async () => {
      try {
        await api('/clave', { method: 'POST', body: Object.fromEntries(names.map((name) => [name, inputs[name].value])) });
        form.reset();
        toast('Contraseña cambiada. Cerramos las demás sesiones abiertas.');
        changed();
      } catch (err) {
        if (err.data?.errors) showErrors(err.data.errors);
        else toast(err.userMessage, 'error');
      }
    });
  });
}

/* ---------- No contar mis visitas ---------- */

function initOptOut() {
  const box = $('#opt-out');
  try {
    box.checked = localStorage.getItem(OPT_OUT_KEY) === '1';
  } catch {
    box.disabled = true; // navegador sin almacenamiento local
  }
  box.addEventListener('change', () => {
    if (box.checked) localStorage.setItem(OPT_OUT_KEY, '1');
    else localStorage.removeItem(OPT_OUT_KEY);
    toast(box.checked ? 'Listo: tus visitas desde este navegador ya no se cuentan.' : 'Tus visitas desde este navegador se vuelven a contar.');
  });
}

export function initAjustes({ changed }) {
  $('#recipients-form').addEventListener('submit', (e) => {
    e.preventDefault();
    whileBusy($('#recipients-save'), async () => {
      if (await saveRecipients()) toast('Guardado. Los próximos avisos llegarán ahí.');
    });
  });
  $('#recipients-test').addEventListener('click', (e) => whileBusy(e.currentTarget, sendTest));
  initPassword(changed);
  initOptOut();
}
