# RIMORA production image (M2)
#
# Packaging boundary, not a trust bypass: the image contains code and the Next.js build only.
# Every secret — SMTP credentials, the approval signing secret, provider keys, database tokens —
# is supplied at runtime through the environment and never appears in a layer.
#
# Three stages:
#   deps    — production dependencies only (nodemailer included, dev tooling excluded)
#   build   — the full dependency set, then `next build`
#   runner  — the built app on `node:22.23.5-alpine3.24` as the non-root user `rimora`

FROM node:22.23.5-alpine3.24 AS deps
WORKDIR /app
# A lockfile-only layer, so a source change does not reinstall dependencies.
COPY package.json package-lock.json ./
# `--omit=dev` after the lockfile install would still fetch dev packages; installing only the
# production set keeps the final image free of compilers, the test loader and drizzle-kit.
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

FROM node:22.23.5-alpine3.24 AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts && npm cache clean --force
COPY . .
# `next build` needs no secret: provider keys are read per request, and the migration files are
# read from disk at runtime (next.config.ts traces ./drizzle).
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:22.23.5-alpine3.24 AS runner
WORKDIR /app
# A dedicated unprivileged account. `adduser -S` creates a system user with no shell.
RUN addgroup -S rimora && adduser -S rimora -G rimora

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    DATABASE_URL=file:/data/rimora.db \
    AI_CALL_BLOB_ROOT=/data \
    SKILLS_ROOT=/data/skills \
    TOOLSPACE_ROOT=/toolspace

# Runtime mounts, both owned by the app user. They stay empty in the image so no data or user
# file can be baked in: `/data` holds the SQLite database, `/toolspace` is the only directory
# the file capability may touch.
RUN mkdir -p /data /toolspace && chown -R rimora:rimora /data /toolspace

COPY --from=deps --chown=rimora:rimora /app/node_modules ./node_modules
COPY --from=build --chown=rimora:rimora /app/.next ./.next
COPY --from=build --chown=rimora:rimora /app/public ./public
COPY --from=build --chown=rimora:rimora /app/drizzle ./drizzle
COPY --from=build --chown=rimora:rimora /app/next.config.ts ./next.config.ts
COPY --from=build --chown=rimora:rimora /app/package.json ./package.json
# The durable Node workers (WP5) are TypeScript entrypoints under src/workers/ and ship with
# the src copy below; they run through the same app loader (`npm run workers`), so no separate
# script copies are needed for them.
# The standalone stdio MCP entrypoint imports the same controlled-tool services as the web route.
# Ship their source and a small TypeScript loader so `npm run mcp:stdio` and `mcp:token` also work
# in the production image; no tests, docs, env files or build tooling beyond TypeScript are copied.
COPY --from=build --chown=rimora:rimora /app/src ./src
COPY --from=build --chown=rimora:rimora /app/scripts/rimora-mcp.mjs /app/scripts/rimora-mcp-token.mjs /app/scripts/rimora-mcp-loader.mjs /app/scripts/register-app-loader.mjs /app/scripts/ai-call-bodies-backfill.mjs ./scripts/
# `next.config.ts` and the MCP loader are TypeScript-aware; only the compiler is carried over from
# the build stage, while the other development dependencies stay out of the runtime image.
COPY --from=build --chown=rimora:rimora /app/node_modules/typescript ./node_modules/typescript

# No `.env` copy anywhere: the image must start with environment supplied by the orchestrator.

USER rimora

EXPOSE 3000

# The health route is public by design, so the check needs no session and no secret.
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health > /dev/null || exit 1

CMD ["npm", "run", "start"]
