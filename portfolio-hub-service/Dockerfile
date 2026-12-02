# Stage 1: build the React web app (needs npm access to install dependencies).
FROM node:22-alpine AS web
WORKDIR /build
COPY package.json tsconfig.base.json ./
COPY packages ./packages
COPY apps/api/package.json apps/api/tsconfig.json ./apps/api/
COPY apps/web ./apps/web
RUN npm install --no-audit --no-fund && npm run build

# Stage 2: the service. Node 22.18+ runs the TypeScript sources directly.
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data PORT=8080
COPY package.json ./
COPY packages ./packages
COPY apps/api ./apps/api
COPY legacy ./legacy
COPY leadership ./leadership
COPY --from=web /build/apps/web/dist ./apps/web/dist
# Installs the optional Postgres driver (pg) for STORE=postgres; SQLite needs nothing.
RUN npm install --omit=dev --workspace @hub/api --no-audit --no-fund || true
RUN mkdir -p /data && chown -R node:node /data /app
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/healthz
CMD ["node", "apps/api/src/server.ts"]
