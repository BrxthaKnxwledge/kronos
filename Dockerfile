# syntax=docker/dockerfile:1
#
# Base image is version-tag pinned (oven/bun:1.3.10-slim), not digest
# pinned: no digest could be verified from the build environment where
# this was last edited, and an unverified digest would be worse than the
# tag. To pin by digest, resolve it on a machine with Docker/registry
# access (`docker buildx imagetools inspect oven/bun:1.3.10-slim`, or
# `docker pull oven/bun:1.3.10-slim` then read RepoDigests from
# `docker image inspect`), then change both FROM lines to
# `oven/bun:1.3.10-slim@sha256:<digest>` and rebuild + smoke-test.
# The apt ca-certificates package is likewise unpinned (Debian slim
# archive); the runtime needs only CA roots for outbound HTTPS.

# ---- Build stage: install packages and build the client + standalone server ----
FROM oven/bun:1.3.10-slim AS build
WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY package.json bun.lock bunfig.toml ./
# Playwright is a devDependency for the CI browser smoke test only; the
# image build never runs it. Skip any browser download and prune the
# packages in the same layer so they do not ship in the build stage.
# (Tailwind/TypeScript devDeps stay: the client build needs Tailwind.)
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
RUN bun install --frozen-lockfile \
  && rm -rf node_modules/playwright node_modules/playwright-core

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
# VOLUME ["/data"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["bun", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/healthz').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["bun", "server/dist/standalone.js"]
