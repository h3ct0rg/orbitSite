# Guía SEO para el propietario · orbit.thesender.net

Esta guía explica qué ya está hecho en el sitio y qué pasos te tocan a ti para que Google y Bing encuentren, entiendan y muestren la landing de Orby Technologic.

## Expectativas honestas

- **Indexación**: tras enviar el sitemap y solicitar la indexación, Google suele rastrear e indexar una página nueva en **unos días** (a veces 1–2 semanas). No es inmediato ni está garantizado.
- **Posicionamiento**: aparecer arriba para búsquedas competitivas como «desarrollo de software a medida» lleva **semanas o meses** y depende de la competencia, de tener más contenido útil y de que otros sitios te enlacen. Al principio es normal aparecer solo al buscar la marca («Orby Technologic»).
- **Nadie puede garantizar una posición** en Google. Desconfía de quien la prometa.
- Las preguntas frecuentes están marcadas con datos estructurados `FAQPage`; desde 2023 Google solo muestra ese resultado enriquecido a sitios gubernamentales o de salud, así que **no esperes ver el desplegable de FAQ** en los resultados. Sigue siendo útil para que los buscadores y asistentes entiendan la página.

## Qué ya está hecho en el sitio

| Elemento | Dónde |
|---|---|
| Título y descripción orientados a «software a medida» y «empresa de desarrollo de software», con mención de los proyectos reales | `public/index.html` (`<title>`, `meta description`) |
| URL canónica absoluta, `hreflang="es"` y `lang="es"` | `public/index.html`, `public/privacidad.html` |
| Open Graph y Twitter/X card con imagen 1200×630 | `public/assets/img/og-image.png` |
| Datos estructurados JSON-LD: `Organization` (con servicios y logo), `WebSite`, `WebPage`, `FAQPage` | `<script type="application/ld+json">` en `public/index.html` |
| `robots.txt` (permite todo salvo `/api/`) y `sitemap.xml` | `public/robots.txt`, `public/sitemap.xml` |
| Fuente autoalojada con precarga y `font-display: swap`; sin peticiones a terceros | `public/assets/fonts/`, `public/assets/css/styles.css` |

Los datos estructurados contienen **solo información real**: nombre, URL, logo, descripción y servicios. No incluyen dirección, teléfono, valoraciones ni reseñas. Si en el futuro tienes un correo o redes públicas, se pueden añadir (`sameAs`, `contactPoint`).

**Cuando cambies el contenido**, actualiza la fecha `<lastmod>` de esa URL en `public/sitemap.xml`. Si cambias una pregunta frecuente, cámbiala también en el JSON-LD (`FAQPage`) para que coincidan exactamente.

## Paso 1 · Google Search Console (imprescindible)

1. Entra en <https://search.google.com/search-console> con la cuenta de Google de la empresa.
2. **Añadir propiedad**. Tienes dos opciones:
   - **Dominio** (recomendada si controlas el DNS de `thesender.net`): escribe `thesender.net`. Google te dará un registro **TXT** (`google-site-verification=...`). Créalo en el panel DNS de tu proveedor para `thesender.net` (host `@`), espera a que propague (minutos u horas) y pulsa **Verificar**. Cubre todos los subdominios, incluido `orbit.`.
   - **Prefijo de URL**: escribe `https://orbit.thesender.net/`. Verifica con un registro TXT/CNAME de DNS o subiendo el archivo HTML que te da Google a `public/` (por ejemplo `public/google1234abcd.html`) y redeplegando.
3. Menú **Sitemaps** → escribe `sitemap.xml` → **Enviar**. Debe quedar en estado «Correcto» con 2 URL detectadas.
4. Menú **Inspección de URLs** → pega `https://orbit.thesender.net/` → **Probar URL publicada** → si todo está bien, **Solicitar indexación**. Repite con `https://orbit.thesender.net/privacidad.html` (opcional).
5. Revisa cada semana durante el primer mes: **Páginas** (indexación), **Rendimiento** (búsquedas por las que apareces, clics, posición media) y **Experiencia → Core Web Vitals**.

## Paso 2 · Bing Webmaster Tools (también alimenta DuckDuckGo, Ecosia y Copilot)

1. Entra en <https://www.bing.com/webmasters>.
2. Opción rápida: **Importar desde Google Search Console** (copia propiedad y sitemap).
3. Si no, añade `https://orbit.thesender.net/`, verifica por DNS (CNAME) o archivo XML, y envía `https://orbit.thesender.net/sitemap.xml`.
4. Usa **Inspección de URL → Solicitar indexación** igual que en Google.

## Paso 3 · Google Business Profile (perfil de empresa)

Te ayuda a aparecer en búsquedas de marca y en Maps aunque no tengas oficina abierta al público.

1. Entra en <https://business.google.com> y crea el perfil «Orby Technologic».
2. Categoría sugerida: **Desarrollador de software** (o «Empresa de software»).
3. Cuando pregunte si los clientes visitan tu local, responde **No** y configúralo como **empresa de servicios a domicilio / zona de servicio**: así **la dirección no se muestra públicamente**. Google puede pedirla igualmente para verificar (videollamada, vídeo o correo postal); solo la ve Google.
4. Define la **zona de servicio** que realmente atiendes (ciudades, regiones o país).
5. Sitio web: `https://orbit.thesender.net/`. Añade descripción, servicios (los seis de la web) y fotos/logo (`public/assets/img/logo-512.png`).
6. Pide reseñas **solo a clientes reales** al terminar proyectos. Nunca las inventes ni las compres (además de ser engañoso, Google las elimina y puede suspender el perfil).

## Paso 4 · Comprobaciones técnicas (después de cada despliegue importante)

| Herramienta | Qué mirar |
|---|---|
| [Prueba de resultados enriquecidos](https://search.google.com/test/rich-results) con `https://orbit.thesender.net/` | Detecta `Organization` y `FAQPage` sin errores. |
| [Validador de Schema.org](https://validator.schema.org/) | Todo el JSON-LD sin errores ni advertencias graves. |
| [PageSpeed Insights](https://pagespeed.web.dev/) (móvil y escritorio) | LCP < 2,5 s, INP < 200 ms, CLS < 0,1. Los datos de campo tardan semanas en aparecer porque requieren visitas reales. |
| Vista previa al compartir (pega el enlace en WhatsApp, LinkedIn o el [Post Inspector de LinkedIn](https://www.linkedin.com/post-inspector/)) | Se ve la imagen 1200×630 con Orbit y el título. Si ves una versión antigua, LinkedIn/Facebook permiten «volver a obtener». |
| `https://orbit.thesender.net/robots.txt` y `/sitemap.xml` | Responden 200 en el dominio real (no 404 ni redirección a la portada). |

Requisito del servidor: el sitio debe servirse **solo por HTTPS** y con un único dominio (redirige `http://` → `https://`; si existiera `www.orbit...`, redirígelo a la versión sin `www`).

## Paso 5 · Medición

- Search Console ya te da búsquedas, clics y posición sin instalar nada.
- Si quieres analítica de visitas, el sitio publica eventos (clics en CTA, envío del formulario) en `window.dataLayer` cuando activas `analytics.enabled` en `public/assets/js/config.js`. Para conectarlo a Google Analytics 4/Tag Manager o a una alternativa sin cookies (Plausible, Umami) hay que añadir su script y **ampliar la política de seguridad (CSP) del servidor** para su dominio, y actualizar el aviso de privacidad (hoy dice que no hay cookies de seguimiento).

## Cómo crecer en búsquedas (próximos pasos de contenido)

Una sola página compite mal por muchas búsquedas distintas. Lo que más ayuda, en orden:

1. **Una página por servicio** (p. ej. `/desarrollo-software-a-medida`, `/integraciones-api`, `/automatizacion-de-procesos`, `/mvp`), cada una con su problema, enfoque, proceso, preguntas propias y llamada a contacto. Añádelas al `sitemap.xml`.
2. **Una página por proyecto real**. La portada ya muestra cuatro plataformas reales (SavioBocatto, Green Vibe, Lita Boutique y Simba) con capturas y enlace. El siguiente paso es una página propia por proyecto con reto, solución y, si el cliente lo autoriza, un resultado medible o un testimonio. No publiques cifras ni opiniones que no puedas respaldar.
3. **Blog o guías prácticas** que respondan dudas de tus clientes potenciales: «¿Cuánto cuesta desarrollar un software a medida?», «MVP: qué incluir y qué dejar fuera», «Cómo integrar tu tienda en línea con tu inventario», «Hojas de cálculo vs. sistema a medida». Mejor 1 artículo útil al mes que muchos superficiales.
4. **Página «Nosotros» ampliada** con las personas del equipo y su experiencia real (refuerza la confianza y la señal E-E-A-T).

## Enlaces entrantes (backlinks)

- Enlaza la web desde tus perfiles: LinkedIn de la empresa y de los fundadores, GitHub, Google Business Profile.
- Directorios serios del sector y de tu país (cámaras de comercio, asociaciones de software, Clutch, GoodFirms) con datos reales.
- Pide a clientes y socios que te mencionen con enlace cuando sea natural (por ejemplo, «desarrollado por Orby Technologic» en el pie de un proyecto, con su permiso).
- Participa con contenido propio: charlas, artículos invitados, respuestas útiles en comunidades.
- **Evita** comprar enlaces o granjas de enlaces: Google puede penalizar el sitio.

## Lista rápida

- [ ] Propiedad verificada en Search Console (TXT en `thesender.net`)
- [ ] `sitemap.xml` enviado y en estado «Correcto»
- [ ] Indexación solicitada para la portada
- [ ] Bing Webmaster Tools importado desde Search Console
- [ ] Google Business Profile creado como empresa de zona de servicio
- [ ] Prueba de resultados enriquecidos y PageSpeed sin errores
- [ ] Vista previa del enlace correcta en WhatsApp/LinkedIn
- [ ] Revisión mensual de Search Console y plan de contenido
