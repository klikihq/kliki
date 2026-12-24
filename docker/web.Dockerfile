# syntax=docker/dockerfile:1
# The web app. Built from the repository root: docker build -f docker/web.Dockerfile .

FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS node

FROM node AS build
ENV NEXT_TELEMETRY_DISABLED=1 \
    TURBO_TELEMETRY_DISABLED=1 \
    CHECKPOINT_DISABLE=1 \
    CI=1
RUN npm install --global pnpm@11.24.0 && npm cache clean --force
WORKDIR /src
# Download packages first, so code changes don't repeat it.
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm fetch
COPY . .
# build:web also builds what the app needs first (database client, demo player).
RUN pnpm install --offline --frozen-lockfile \
 && pnpm build:web

FROM node AS runtime
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    STORAGE_LOCAL_PATH=/data/files
WORKDIR /app
COPY --from=build /src/apps/web/.next/standalone ./
COPY --from=build /src/packages/db/prisma/migrations ./migrations
COPY docker/entrypoint.sh docker/migrate.mjs docker/data.sh ./docker/
# install.sh takes these out, so they always fit the version.
COPY docker/release/backup.sh docker/release/restore.sh ./docker/release/
RUN chmod 0555 /app/docker/entrypoint.sh /app/docker/release/*.sh \
 && mkdir -p /data/files \
 && chown -R node:node /data
USER node
EXPOSE 3000
VOLUME ["/data"]
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=5 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
ENTRYPOINT ["/app/docker/entrypoint.sh"]
