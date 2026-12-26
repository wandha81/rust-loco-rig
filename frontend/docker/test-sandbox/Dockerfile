# RIMORA test sandbox image
#
# Deterministic, offline-capable environment for verifying the repository itself:
# `npm test`, `npm run typecheck`, `npm run lint`, `next build` and Playwright.
#
# This is deliberately **not** the production image (`/Dockerfile`):
#   * it carries dev dependencies, TypeScript, drizzle-kit and a Chromium build;
#   * it receives no secrets, no database, no bind mount of the host home or the
#     Docker socket — the repository is mounted read-only at `/workspace` and the
#     tests run against a throwaway copy in `/work`;
#   * it never runs as root and never publishes a port.
#
# The source tree is NOT baked in: the image is a toolchain, the checkout is data.
# See docs/testing/docker-test-sandbox.md.

# syntax=docker/dockerfile:1.7

FROM node:22-bookworm-slim AS base

# CI makes npm/Next non-interactive; the telemetry and fund flags keep the
# sandbox from opening sockets it does not need.
ENV CI=1 \
    NEXT_TELEMETRY_DISABLED=1 \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    npm_config_fund=false \
    npm_config_audit=false \
    npm_config_update_notifier=false

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl git tar tini \
 && rm -rf /var/lib/apt/lists/*

# Dependencies are installed once, in their own layer, so a source edit never
# pays for `npm ci` again. `--ignore-scripts` matches the repository's own
# install contract (see README "Verify").
WORKDIR /opt/rimora-deps
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts && npm cache clean --force

# Chromium and its system libraries, installed at build time so that test runs
# can happen with `network_mode: none`. Keep this version in step with
# devDependencies["@playwright/test"] in package.json — tests/unit/sandbox-image.test.mjs
# fails the suite when the two drift apart.
RUN npx playwright@1.65.2 install --with-deps chromium \
 && rm -rf /var/lib/apt/lists/* /root/.npm

RUN useradd --create-home --uid 1000 --shell /bin/bash tester \
 && mkdir -p /work /artifacts \
 && chown -R tester:tester /work /artifacts /opt/rimora-deps

COPY --chmod=0755 run.sh /usr/local/bin/rimora-test

USER tester
WORKDIR /work

# tini reaps the orphaned processes a Playwright run leaves behind; without it a
# cancelled suite can pin a zombie web server inside the container.
ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/rimora-test"]
CMD ["unit"]
