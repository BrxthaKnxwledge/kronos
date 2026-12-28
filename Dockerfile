# syntax=docker/dockerfile:1

# ---- Build stage: install packages and build the client + standalone server ----
FROM oven/bun:1.3.10-slim AS build
WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY package.json bun.lock bunfig.toml ./
RUN bun install --frozen-lockfile

COPY . .
RUN bun run build

# ---- Runtime stage ----
FROM oven/bun:1.3.10-slim AS runtime
WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && mkdir -p /data \
  && chown bun:bun /data

ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    DATABASE_PATH=/data/kronos.db \
    CLIENT_DIST=/app/client/dist \
    MIGRATIONS_DIR=/app/drizzle

COPY --from=build /app/server/dist/standalone.js ./server/dist/standalone.js
COPY --from=build /app/server/dist/restore.js ./server/dist/restore.js
COPY --from=build /app/client/dist ./client/dist
COPY --from=build /app/drizzle ./drizzle
# Native SQLite binding loaded at runtime by the bundled server.
COPY --from=build /app/node_modules/@libsql ./node_modules/@libsql
COPY --from=build /app/node_modules/libsql ./node_modules/libsql

USER bun
VOLUME ["/data"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["bun", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/healthz').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["bun", "server/dist/standalone.js"]
