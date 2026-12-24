# Orby Technologic · Landing

Landing de una sola página (HTML + CSS + JS vanilla) servida por Node + Express, con un endpoint `POST /api/contact` que envía las consultas del formulario por SMTP (nodemailer). La mascota **Orbit** está dibujada como SVG inline.

## Estructura

```
public/                  ← lo único que se sirve al navegador
  index.html             landing (hero, marquesina, proyectos reales, servicios, proceso, nosotros, FAQ, contacto)
  privacidad.html        aviso de privacidad
  assets/css/styles.css  estilos (tokens de diseño en :root)
  assets/js/main.js      navegación, reveal, marquesina, parallax del hero, formulario
  assets/js/config.js    canales de contacto opcionales y analítica
  assets/js/validation.js reglas de validación (compartidas con el servidor)
  assets/img/            favicon.svg, og-image.png (1200×630), logo-512.png, apple-touch-icon.png
  assets/img/proyectos/  capturas reales (webp) de las plataformas del portafolio
  assets/fonts/          Plus Jakarta Sans autoalojada (woff2 + OFL)
  robots.txt, sitemap.xml SEO (ver SEO.md)
server/
  index.js               arranque (lee .env)
  app.js                 Express: cabeceras de seguridad, estáticos, /api/contact
  mailer.js              transporte SMTP y composición del correo
  rate-limit.js          límite de peticiones por IP en memoria
  trust-proxy.js         resolución segura de TRUST_PROXY (IP real tras proxy)
Dockerfile, docker-compose.yml, .dockerignore   despliegue en contenedor
test/                    pruebas con node:test (sin enviar correos reales)
assets/img/orbit-reference.png  referencia original de la mascota (no se sirve)
```

`.env`, `server/`, `package.json` y `node_modules/` **no** se sirven: Express solo expone `public/`.

## Requisitos

- Node.js 20 o superior (probado con Node 24).
- Una cuenta SMTP (p. ej. Gmail con contraseña de aplicación, puerto 465 SSL).

## Configuración

1. Instala dependencias: `npm install`
2. Copia `.env.example` a `.env` y complétalo:

| Variable | Descripción |
|---|---|
| `PORT` | Puerto HTTP (por defecto 3000). |
| `SMTP_HOST` | Servidor SMTP, p. ej. `smtp.gmail.com`. |
| `SMTP_PORT` | Puerto SMTP, p. ej. `465`. |
| `SMTP_SECURE` | `true` para SSL/TLS directo (465); `false` para STARTTLS (587). |
| `SMTP_USER` | Usuario SMTP; también es el remitente del correo. |
| `SMTP_PASS` | Contraseña (o contraseña de aplicación). |
| `MAIL_FROM_NAME` | Nombre visible del remitente, p. ej. `Orby Technologic`. |
| `CONTACT_TO` | Correo que recibe las consultas. Si está vacío se usa `SMTP_USER`. |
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

## API

`POST /api/contact` — JSON (o `application/x-www-form-urlencoded` para el envío sin JavaScript, que responde con una página HTML simple).

Campos: `nombre`, `email`, `empresa?`, `tipo`, `presupuesto?`, `plazo?`, `mensaje`, `consentimiento`, `website` (honeypot, debe ir vacío).

| Respuesta | Caso |
|---|---|
| `200 {"ok":true}` | Enviado (o honeypot detectado: no se envía, pero no se revela). |
| `400 {"ok":false,"error":"validation","errors":{campo:mensaje}}` | Validación fallida (mismos textos que el cliente). |
| `400 {"ok":false,"error":"bad_request"}` | JSON malformado. |
| `413 {"ok":false,"error":"payload_too_large"}` | Body > 16 KB. |
| `415` | Content-Type no soportado. |
| `429 {"ok":false,"error":"rate_limited"}` | Más de 5 peticiones por IP en 15 minutos. |
| `502 {"ok":false,"error":"send_failed"}` | Fallo del servidor SMTP. |

Seguridad: validación en servidor con listas blancas, sin CR/LF ni caracteres de control en campos que van a cabeceras, `replyTo` = correo validado del visitante, cuerpo HTML escapado, límite de body, honeypot, rate-limit en memoria, cabeceras con Helmet (CSP compatible con Google Fonts, sin scripts inline). Los logs registran solo eventos y códigos técnicos, nunca datos personales.

## Pruebas

```bash
npm test
```

Ejecuta `node:test` sobre la validación, la composición del correo y el endpoint (con un transporte simulado: **no se envían correos**). Incluye casos de inyección de cabeceras, honeypot, 413, 429, fallo SMTP y que `/.env`, `/server/*` y `/package.json` devuelven 404.

Prueba manual rápida con el servidor en marcha:

```bash
curl -i -X POST http://localhost:3000/api/contact -H "content-type: application/json" -d '{"nombre":"A"}'   # → 400
curl -i http://localhost:3000/.env                                                                       # → 404
```

## Despliegue con Docker (https://orbit.thesender.net)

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
4. Actualizar: `git pull && docker compose up -d --build`. Parar: `docker compose down`.
5. Envía una consulta de prueba desde https://orbit.thesender.net y confirma su llegada a `CONTACT_TO`.

### Proxy inverso (TLS)

El proxy debe **reemplazar o añadir** `X-Forwarded-For` con la IP real del cliente (los tres ejemplos lo hacen). Con el default del compose `TRUST_PROXY=loopback, uniquelocal` se confía solo en el proxy del host/red Docker; una IP pública nunca puede falsificar su IP. Si hay otra capa delante (p. ej. Cloudflare), añade sus rangos o usa el número de saltos (`TRUST_PROXY=2`) **solo** si el contenedor no es accesible directamente.

**Caddy** (`/etc/caddy/Caddyfile`, certificado automático):
```caddy
orbit.thesender.net {
	encode zstd gzip
	reverse_proxy 127.0.0.1:3000
}
```

**nginx** (certificado con `certbot --nginx -d orbit.thesender.net`):
```nginx
server {
    listen 443 ssl http2;
    server_name orbit.thesender.net;
    # ssl_certificate / ssl_certificate_key gestionados por certbot
    client_max_body_size 32k;
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
server { listen 80; server_name orbit.thesender.net; return 301 https://$host$request_uri; }
```

**Traefik**: en `docker-compose.yml` hay labels comentadas; descoméntalas, quita `ports` y une el servicio a la red externa de Traefik.

> Si cambias `HOST_BIND` a `0.0.0.0` (exponer el puerto sin proxy), deja `TRUST_PROXY=false` o la IP exacta del proxy: con un número de saltos cualquiera podría falsificar `X-Forwarded-For`.

## Despliegue sin Docker

1. Servidor con Node 20+ (VPS, Render, Railway, Fly.io…). Sube el código **sin** `.env` ni `node_modules`.
2. `npm ci --omit=dev` (o `npm install --omit=dev`).
3. Define las variables de entorno en el panel del proveedor o en un `.env` en el servidor.
4. `npm start` (con un gestor de procesos como `pm2` o systemd en un VPS). Escucha en `0.0.0.0:${PORT}` (`HOST` lo cambia).
5. Pon delante HTTPS (Nginx/Caddy o el del proveedor). Con el proxy en el mismo host basta el default (`loopback`); en PaaS usa el número de saltos que indique el proveedor (p. ej. `TRUST_PROXY=1`).
6. Tras desplegar, envía una consulta de prueba desde el formulario y confirma su llegada a `CONTACT_TO`.

El rate-limit es en memoria: vale para una sola instancia. Si se escalan varias instancias, usar un almacén compartido (p. ej. Redis).

## Pendientes conocidos

- Pasos de posicionamiento en Google (Search Console, sitemap, Business Profile): ver [SEO.md](SEO.md).
- Confirmar canales públicos en `config.js` y rangos de presupuesto con el propietario.
