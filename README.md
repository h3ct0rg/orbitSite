# Orby Technologic · Landing

Landing de una sola página (HTML + CSS + JS vanilla) servida por Node + Express. Las consultas del formulario se guardan en un SQLite local y se avisan por correo (nodemailer); la estadística de tráfico es propia y anónima, y todo se ve en un panel privado en `/admin`. La mascota **Orbit** está dibujada como SVG inline.

## Estructura

```
public/                  ← lo único que se sirve al navegador
  index.html             landing (hero, marquesina, proyectos reales, servicios, proceso, nosotros, FAQ, contacto)
  privacidad.html        aviso de privacidad
  assets/css/styles.css  estilos (tokens de diseño en :root)
  assets/js/main.js      navegación, reveal, marquesina, parallax del hero, formulario
  assets/js/config.js    canales de contacto opcionales y estadística (activar/desactivar)
  assets/js/analytics.js estadística anónima del visitante → POST /api/evento
  assets/js/validation.js reglas de validación (compartidas con el servidor)
  assets/img/            favicon.svg, og-image.jpg (1200×630), logo-512.png, apple-touch-icon.png
  assets/img/proyectos/  capturas reales (webp) de las plataformas del portafolio
  assets/fonts/          Plus Jakarta Sans autoalojada (woff2 + OFL)
  robots.txt, sitemap.xml SEO (ver SEO.md)
server/
  index.js               arranque (lee .env)
  app.js                 Express: cabeceras de seguridad, estáticos, /api/contact, /api/evento
  db.js                  SQLite (`node:sqlite`): apertura, esquema versionado
  contacts.js            consultas: guardado, listado, CSV
  notifier.js            avisos por correo en segundo plano y destinatarios
  analytics.js           registro anónimo de tráfico, retención
  metrics.js             cálculos del dashboard
  admin.js, auth.js      panel: rutas, sesiones, contraseña, anti-CSRF
  time.js                días y horas en hora de Bolivia
  mailer.js              transporte SMTP y composición del correo
  rate-limit.js          límite de peticiones por IP en memoria
  trust-proxy.js         resolución segura de TRUST_PROXY (IP real tras proxy)
admin/                   interfaz del panel (fuera de public/; solo se sirve bajo /admin)
data/orby.db             base de datos local (se crea sola; no se sube ni se sirve)
Dockerfile, docker-compose.yml, .dockerignore   despliegue en contenedor
test/                    pruebas con node:test (sin enviar correos reales)
assets/img/orbit-reference.png  referencia original de la mascota (no se sirve)
```

`.env`, `data/`, `server/`, `package.json` y `node_modules/` **no** se sirven: Express solo expone `public/` y, con sesión iniciada, los archivos del panel.

## Requisitos

- Node.js 22.13 o superior (probado con Node 24): incluye SQLite, no hay que instalar ningún motor de base de datos.
- Una cuenta SMTP (p. ej. Gmail con contraseña de aplicación, puerto 465 SSL).

## Configuración

1. Instala dependencias: `npm install`
2. Copia `.env.example` a `.env` y complétalo:

| Variable | Descripción |
|---|---|
| `PORT` | Puerto HTTP (por defecto 3000). |
| `SMTP_HOST` | Servidor SMTP, p. ej. `smtp.gmail.com`. |
| `SMTP_PORT` | Puerto SMTP, p. ej. `465`. |
| `SMTP_SECURE` | `true` para SSL/TLS directo (465); `false` para STARTTLS (587), que entonces es obligatorio. |
| `SMTP_FALLBACK_PORT` | Opcional. Puerto de reserva si el principal no conecta (p. ej. `465`). No se usa si el servidor rechaza la clave ni si el mensaje ya se empezó a transmitir. |
| `SMTP_USER` | Usuario SMTP; también es el remitente del correo. |
| `SMTP_PASS` | Contraseña (o contraseña de aplicación). |
| `MAIL_FROM_NAME` | Nombre visible del remitente, p. ej. `Orby Technologic`. |
| `CONTACT_TO` | Correo que recibe las consultas mientras no se elija otro en el panel → Ajustes. Si está vacío se usa `SMTP_USER`. |
| `ADMIN_USER` | Correo con el que se entra a `/admin`. |
| `ADMIN_PASSWORD` | Contraseña **inicial** del panel (mínimo 8 caracteres). Sin usuario o contraseña válidos, `/admin` responde 404. |
| `DB_PATH` | Archivo SQLite. Por defecto `data/orby.db`. |
| `ANALYTICS_RETENTION_DAYS` | Días que se conserva el tráfico (730 por defecto). Las consultas no caducan. |
| `TRUST_PROXY` | Proxies de confianza para leer la IP real (`X-Forwarded-For`) y aplicar el rate-limit por visitante. Vacío = `loopback` (proxy en el mismo host). Admite número de saltos (`1`–`10`), nombres/IP/CIDR (`loopback, uniquelocal`, `10.0.0.2`) o `false`. `true`/`*` se rechazan (permitirían falsificar la IP) y se usa `loopback`. |
| `NODE_ENV` | `production` en servidor. |
| `HOST_PORT` / `HOST_BIND` | Solo Docker Compose: puerto y dirección del host donde se publica el contenedor (por defecto `127.0.0.1:3000`). |

Las credenciales y el correo receptor viven solo en `.env` (está en `.gitignore`). Nunca los pongas en `public/`.

3. Canales opcionales (correo público, teléfono, WhatsApp, redes): edita `public/assets/js/config.js`. Un valor vacío oculta el canal; si todos están vacíos, el bloque "Otros canales" no aparece. Las redes solo se muestran con URL `https://`.

4. Proyectos del portafolio (sección `#proyectos`): el texto y los enlaces están en `public/index.html` (y en el `ItemList` del JSON-LD); las capturas en `public/assets/img/proyectos/` (`<proyecto>-desktop.webp` 1200×750, `<proyecto>-movil.webp` 390×844). Se sirven locales porque la CSP solo admite recursos propios: no enlaces imágenes de otros dominios ni uses `style=""` inline.

5. Opciones del formulario (tipo de proyecto, presupuesto, plazo): las listas blancas están en `public/assets/js/validation.js` y las opciones visibles en `public/index.html`; si cambias una, cambia la otra.

## Ejecución

```bash
npm start            # http://localhost:3000 (o el PORT de .env)
```

El servidor no arranca si faltan `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER` o `SMTP_PASS`.

## Panel privado (`/admin`)

No se enlaza desde ninguna parte ni aparece en buscadores: se entra escribiendo `https://tu-dominio/admin`.

- **Resumen**: visitas, visitantes, tiempo, consultas, secciones y proyectos más vistos, procedencia, dispositivos, horarios, embudo y campañas. "Visitantes" cuenta a cada persona una vez **por día**: no se la reconoce entre días.
- **Consultas**: búsqueda, estados, respuesta por correo, reenvío de avisos fallidos y descarga CSV (separado por `;`, para Excel en español).
- **Ajustes**: a qué correos llegan los avisos, correo de prueba, cambio de contraseña y "No contar mis visitas en este navegador".

**Contraseña.** `ADMIN_PASSWORD` es solo la inicial. Al cambiarla en el panel se guarda su hash `scrypt` en la base de datos y pasa a mandar esa. **Si la olvidas**: pon en `.env` una `ADMIN_PASSWORD` distinta de la que había y reinicia (`docker compose up -d`); vuelve a valer la del entorno y se cierran todas las sesiones. Las sesiones duran 12 horas; tras 5 intentos fallidos hay que esperar 15 minutos.

**Campañas.** Comparte enlaces con etiquetas para medirlos: `https://tu-dominio/?utm_source=facebook&utm_medium=anuncio&utm_campaign=navidad`.

**Privacidad de la estadística.** Sin cookies ni terceros. La IP y el navegador solo se usan en memoria para calcular un hash con una sal aleatoria que se borra cada día; nunca se guardan. Para desactivarla: `analytics.enabled: false` en `config.js`.

## API

`POST /api/contact` — JSON (o `application/x-www-form-urlencoded` para el envío sin JavaScript, que responde con una página HTML simple).

Campos: `nombre`, `email`, `empresa?`, `tipo`, `presupuesto?`, `plazo?`, `mensaje`, `consentimiento`, `website` (honeypot, debe ir vacío).

| Respuesta | Caso |
|---|---|
| `200 {"ok":true}` | Consulta guardada; el correo sale en segundo plano y su resultado se ve en el panel (o honeypot detectado: no se guarda ni se envía, pero no se revela). |
| `400 {"ok":false,"error":"validation","errors":{campo:mensaje}}` | Validación fallida (mismos textos que el cliente). |
| `400 {"ok":false,"error":"bad_request"}` | JSON malformado. |
| `413 {"ok":false,"error":"payload_too_large"}` | Body > 16 KB. |
| `415` | Content-Type no soportado. |
| `429 {"ok":false,"error":"rate_limited"}` | Más de 5 peticiones por IP en 15 minutos. |
| `502 {"ok":false,"error":"send_failed"}` | Fallaron la base de datos **y** el correo. |

`POST /api/evento` — estadística (la envía `analytics.js`). Responde `204`; máximo 4 KB y 240 peticiones por minuto e IP.

Seguridad: validación en servidor con listas blancas, sin CR/LF ni caracteres de control en campos que van a cabeceras, `replyTo` = correo validado del visitante, cuerpo HTML escapado, límite de body, honeypot, rate-limit en memoria, cabeceras con Helmet (CSP `'self'`, sin scripts ni estilos inline). Los logs registran solo eventos y códigos técnicos, nunca datos personales.

## Pruebas

```bash
npm test
```

Ejecuta `node:test` sobre la validación, el correo, los endpoints, el panel, la contraseña y las métricas (con un transporte simulado y la base de datos en memoria: **no se envían correos ni se toca `data/`**). Incluye casos de inyección de cabeceras, honeypot, 413, 429, fallo SMTP y que `/.env`, `/server/*` y `/package.json` devuelven 404.

Prueba manual rápida con el servidor en marcha:

```bash
curl -i -X POST http://localhost:3000/api/contact -H "content-type: application/json" -d '{"nombre":"A"}'   # → 400
curl -i http://localhost:3000/.env                                                                       # → 404
```

## Despliegue con Docker (https://orby.thesender.net)

Imagen `node:24-alpine` multi-stage, usuario no root, `npm ci --omit=dev`, `HEALTHCHECK` contra `GET /healthz`. El compose publica el contenedor solo en `127.0.0.1:${HOST_PORT:-3000}`: el tráfico público entra por un proxy inverso con TLS en el mismo servidor.

1. Copia el código al servidor (sin `.env` ni `node_modules`), p. ej. `git clone` o `rsync -av --exclude node_modules --exclude .env ./ usuario@servidor:/opt/orby/`.
2. Copia el `.env` por un canal seguro y restringe permisos:
   ```bash
   scp .env usuario@servidor:/opt/orby/.env
   ssh usuario@servidor 'chmod 600 /opt/orby/.env'
   ```
   (o créalo en el servidor a partir de `.env.example`). `.dockerignore` excluye `.env`: nunca entra en la imagen; Compose lo inyecta en tiempo de ejecución con `env_file`.
3. Arranca y verifica:
   ```bash
   docker compose up -d --build
   docker compose ps                     # STATUS debe pasar a (healthy)
   curl -I http://127.0.0.1:3000/        # 200
   docker compose logs -f web            # logs rotados: 3 × 10 MB
   ```
4. Actualizar: `git pull && docker compose up -d --build`. Parar: `docker compose down`. **Nunca uses `docker compose down -v`**: borraría el volumen `orby-data` con las consultas y la estadística.
5. Envía una consulta de prueba desde https://orby.thesender.net y confirma su llegada a `CONTACT_TO`.

### Si el servidor ya tenía una versión anterior

Añade a su `.env`: `ADMIN_USER` y `ADMIN_PASSWORD` (obligatorias para tener panel) y, si quieres, `SMTP_FALLBACK_PORT` y `ANALYTICS_RETENTION_DAYS`. `DB_PATH` lo fija el compose. El volumen `orby-data` se crea solo.

### Copia de seguridad

Todo está en un archivo, dentro del volumen `orby-data`. No lo copies directamente con el servidor en marcha (los últimos cambios están en archivos auxiliares); genera una copia consistente y sácala del contenedor:

```bash
docker compose exec web node -e "new (require('node:sqlite').DatabaseSync)('/app/data/orby.db').exec(\"VACUUM INTO '/app/data/copia.db'\")"
docker cp orby-landing:/app/data/copia.db ./orby-$(date +%F).db
docker compose exec web rm /app/data/copia.db
```

Contiene datos personales: guárdala en un lugar seguro. Para restaurar, con el servicio parado:

```bash
docker compose stop
docker run --rm -v orby-data:/data -v "$PWD":/copia node:24-alpine sh -c \
  "rm -f /data/orby.db-wal /data/orby.db-shm && cp /copia/orby-AAAA-MM-DD.db /data/orby.db && chown node:node /data/orby.db"
docker compose start
```

### Proxy inverso (TLS)

El proxy debe **reemplazar o añadir** `X-Forwarded-For` con la IP real del cliente (los tres ejemplos lo hacen). Con el default del compose `TRUST_PROXY=loopback, uniquelocal` se confía solo en el proxy del host/red Docker; una IP pública nunca puede falsificar su IP. Si hay otra capa delante (p. ej. Cloudflare), añade sus rangos o usa el número de saltos (`TRUST_PROXY=2`) **solo** si el contenedor no es accesible directamente.

**Caddy** (`/etc/caddy/Caddyfile`, certificado automático):
```caddy
orby.thesender.net {
	encode zstd gzip
	reverse_proxy 127.0.0.1:3000
}
```

**nginx** (certificado con `certbot --nginx -d orby.thesender.net`):
```nginx
server {
    listen 443 ssl http2;
    server_name orby.thesender.net;
    # ssl_certificate / ssl_certificate_key gestionados por certbot
    client_max_body_size 32k;
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
server { listen 80; server_name orby.thesender.net; return 301 https://$host$request_uri; }
```

**Traefik**: en `docker-compose.yml` hay labels comentadas; descoméntalas, quita `ports` y une el servicio a la red externa de Traefik.

> Si cambias `HOST_BIND` a `0.0.0.0` (exponer el puerto sin proxy), deja `TRUST_PROXY=false` o la IP exacta del proxy: con un número de saltos cualquiera podría falsificar `X-Forwarded-For`.

## Despliegue sin Docker

1. Servidor con Node 22.13+ (VPS, Render, Railway, Fly.io…). Sube el código **sin** `.env` ni `node_modules`.
2. `npm ci --omit=dev` (o `npm install --omit=dev`).
3. Define las variables de entorno en el panel del proveedor o en un `.env` en el servidor.
4. `npm start` (con un gestor de procesos como `pm2` o systemd en un VPS). Escucha en `0.0.0.0:${PORT}` (`HOST` lo cambia).
5. Pon delante HTTPS (Nginx/Caddy o el del proveedor). Con el proxy en el mismo host basta el default (`loopback`); en PaaS usa el número de saltos que indique el proveedor (p. ej. `TRUST_PROXY=1`).
6. Tras desplegar, envía una consulta de prueba desde el formulario y confirma su llegada a `CONTACT_TO`.

El rate-limit es en memoria: vale para una sola instancia. Si se escalan varias instancias, usar un almacén compartido (p. ej. Redis).

## Pendientes conocidos

- Pasos de posicionamiento en Google (Search Console, sitemap, Business Profile): ver [SEO.md](SEO.md).
- Confirmar canales públicos en `config.js` y rangos de presupuesto con el propietario.
