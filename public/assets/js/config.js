// Configuración pública del sitio (se sirve al navegador: NO pongas aquí credenciales
// ni el correo que recibe el formulario; eso vive solo en .env del servidor).
//
// Canales opcionales: deja el valor vacío ('') para ocultarlo. Si todos están vacíos,
// el bloque "Otros canales" no se genera.
export const config = {
  channels: {
    email: '', // correo público de contacto, p. ej. 'hola@tudominio.com'
    phone: '', // teléfono en formato internacional, p. ej. '+56 9 1234 5678'
    whatsapp: '', // número solo dígitos con código de país, p. ej. '56912345678'
    linkedin: '', // URL completa https://...
    instagram: '',
    facebook: '',
    x: '',
  },
  // Analítica: si se habilita, los eventos se publican en window.dataLayer (sin datos de los campos).
  analytics: {
    enabled: false,
  },
  // Tiempo máximo de espera del envío del formulario (ms).
  requestTimeoutMs: 15000,
};
