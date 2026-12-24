// Botones "Mostrar / Ocultar" de los campos de contraseña.
for (const button of document.querySelectorAll('[data-toggle-password]')) {
  const input = document.getElementById(button.dataset.togglePassword);
  button.addEventListener('click', () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    button.textContent = show ? 'Ocultar' : 'Mostrar';
    button.setAttribute('aria-label', `${show ? 'Ocultar' : 'Mostrar'} ${button.dataset.name}`);
  });
}
