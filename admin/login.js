// Página de entrada al panel.
const form = document.getElementById('login-form');
const alertBox = document.getElementById('login-alert');
const submit = document.getElementById('login-submit');
const orbit = document.querySelector('.orbit');

const MESSAGES = {
  401: 'El correo o la contraseña no son correctos.',
  429: 'Demasiados intentos fallidos. Espera 15 minutos y vuelve a probar.',
};

function showError(message) {
  alertBox.textContent = message;
  orbit.dataset.state = 'error';
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const { usuario, clave } = form.elements;
  alertBox.textContent = '';
  if (!usuario.value.trim() || !clave.value) {
    showError('Escribe tu correo y tu contraseña.');
    (usuario.value.trim() ? clave : usuario).focus();
    return;
  }
  submit.disabled = true;
  submit.textContent = 'Entrando…';
  orbit.dataset.state = 'sending';
  let status = 0;
  try {
    const res = await fetch('/admin/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usuario: usuario.value, clave: clave.value }),
    });
    status = res.status;
  } catch { /* sin conexión: status 0 */ }

  if (status === 200) {
    orbit.dataset.state = 'success';
    // La cookie vale para /admin exacto; recargar conserva la sección pedida en "#…".
    if (location.pathname === '/admin') location.reload();
    else location.replace(`/admin${location.hash}`);
    return;
  }
  submit.disabled = false;
  submit.textContent = 'Entrar';
  showError(MESSAGES[status] ?? 'No pudimos conectar con el servidor. Inténtalo de nuevo.');
  clave.focus();
  clave.select();
});
