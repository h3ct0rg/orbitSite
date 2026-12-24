# syntax=docker/dockerfile:1

# --- deps: solo dependencias de producción ---
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

# --- runtime ---
FROM node:24-alpine AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    DB_PATH=/app/data/orby.db
WORKDIR /app
# Archivos propiedad de root y de solo lectura para el usuario "node" (no root).
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY server ./server
COPY admin ./admin
COPY public ./public
# Único directorio escribible: la base de datos SQLite. El volumen nuevo hereda este dueño.
RUN mkdir -p /app/data && chown node:node /app/data && chmod 700 /app/data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/index.js"]
