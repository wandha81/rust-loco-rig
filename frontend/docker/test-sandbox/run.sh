#!/usr/bin/env bash
# RIMORA test sandbox entrypoint.
#
# Stages the mounted checkout into a scratch directory, links the image's
# pre-installed dependencies, then runs one profile:
#
#   static   npm run typecheck && npm run lint
#   unit     npm test                    (Node 22 default recursive discovery under tests/)
#   e2e      npm run build && npx playwright test
#   all      static, unit, then e2e
#   shell    interactive bash in the staged tree
#
# Why stage a copy instead of running in place: the checkout is mounted
# read-only, so a test (or a compromised dependency) cannot modify the working
# tree, and `next build` can write `.next` without touching the host.
set -euo pipefail

SRC="${SANDBOX_WORKSPACE:-/workspace}"
WORK="${SANDBOX_WORK:-/work}"
DEPS="${SANDBOX_DEPS:-/opt/rimora-deps/node_modules}"
PROFILE="${1:-unit}"
DRY_RUN="${SANDBOX_DRY_RUN:-0}"
HOME_DIR="${SANDBOX_HOME:-/tmp/home}"

log() { printf '[rimora-test] %s\n' "$*" >&2; }

run() {
  if [ "$DRY_RUN" = "1" ]; then
    log "would run: $*"
    return 0
  fi
  "$@"
}

usage() {
  cat >&2 <<'USAGE'
usage: rimora-test <static|unit|e2e|all|shell>

environment:
  SANDBOX_WORKSPACE   checkout to test            (default /workspace)
  SANDBOX_WORK        scratch tree, wiped each run (default /work)
  SANDBOX_DEPS        pre-installed node_modules  (default /opt/rimora-deps/node_modules)
  SANDBOX_DRY_RUN     set to 1 to print commands without running them
  RIMORA_E2E_SMOKE     set to 1 to run the signed-in browser journeys
USAGE
}

case "$PROFILE" in
  static|unit|e2e|all|shell) ;;
  -h|--help|help) usage; exit 0 ;;
  *) log "unknown profile: $PROFILE"; usage; exit 64 ;;
esac

[ -d "$SRC" ] || { log "no checkout mounted at $SRC"; usage; exit 66; }

stage() {
  log "staging $SRC -> $WORK"
  mkdir -p "$WORK" "$HOME_DIR"
  # Fresh tree per run: a stale `.next` or a deleted test file must never be
  # able to make a failing suite look green.
  find "$WORK" -mindepth 1 -maxdepth 1 -exec rm -rf {} +

  tar -C "$SRC" \
    --exclude=./.git \
    --exclude=./node_modules \
    --exclude=./.next \
    --exclude=./coverage \
    --exclude=./toolspace \
    --exclude=./toolspace-dev \
    --exclude=./data \
    --exclude='*.db' \
    --exclude='*.db-journal' \
    --exclude='*.db-wal' \
    --exclude='*.db-shm' \
    --exclude=./*.tsbuildinfo \
    -cf - . | tar -C "$WORK" -xf -

  if [ -d "$DEPS" ]; then
    rm -rf "$WORK/node_modules"
    ln -s "$DEPS" "$WORK/node_modules"
  else
    log "warning: $DEPS missing — falling back to the checkout's node_modules"
  fi
}

scratch_env() {
  export HOME="$HOME_DIR"
  export NODE_ENV=test
  export DATABASE_URL="file:$HOME_DIR/rimora-test.db"
  export RIMORA_E2E_DATABASE_URL="file:$HOME_DIR/rimora-e2e.db"
  # The browser journeys must not inherit a demo-mode or employee-surface flag
  # from the caller's shell; the sandbox always tests the gated configuration.
  export AUTH_DISABLED=false
  export EMPLOYEE_VIEW_ENABLED=false
}

profile_static() {
  run npm run typecheck
  run npm run lint
}

profile_unit() {
  run npm test
}

profile_e2e() {
  run npm run build
  run npx playwright test
}

stage
scratch_env
cd "$WORK"

case "$PROFILE" in
  static) profile_static ;;
  unit) profile_unit ;;
  e2e) profile_e2e ;;
  all) profile_static; profile_unit; profile_e2e ;;
  shell)
    log "staged tree at $WORK (read-only checkout at $SRC)"
    exec bash
    ;;
esac

log "profile '$PROFILE' finished"
