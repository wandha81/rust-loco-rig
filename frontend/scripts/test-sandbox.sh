#!/usr/bin/env bash
# Run the repository's verification inside the Docker test sandbox.
#
#   ./scripts/test-sandbox.sh build      # build/refresh the toolchain image
#   ./scripts/test-sandbox.sh static     # typecheck + lint
#   ./scripts/test-sandbox.sh unit       # npm test (the 718-case suite)
#   ./scripts/test-sandbox.sh e2e        # next build + Playwright
#   ./scripts/test-sandbox.sh all        # static, unit, e2e
#   ./scripts/test-sandbox.sh shell      # interactive shell in the staged tree
#
# Every run is a fresh `--rm` container: no state survives except the named
# `work` volume, which the entrypoint wipes before staging the checkout.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

COMPOSE_FILE="docker/test-sandbox/compose.yaml"

usage() {
  sed -n '2,12p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//' >&2
}

if ! command -v docker >/dev/null 2>&1; then
  echo "test-sandbox: docker is not installed or not on PATH" >&2
  exit 69
fi

if ! docker info >/dev/null 2>&1; then
  echo "test-sandbox: the Docker daemon is not reachable" >&2
  exit 69
fi

profile="${1:-unit}"

case "$profile" in
  build)
    docker compose -f "$COMPOSE_FILE" build
    ;;
  static|unit|e2e|all)
    # -T: no pseudo-TTY, so the same command works from a terminal and from a
    # non-interactive wrapper (CI-less local gate, editor task, agent runner).
    RIMORA_TEST_PROFILE="$profile" docker compose -f "$COMPOSE_FILE" run --rm -T sandbox
    ;;
  shell)
    RIMORA_TEST_PROFILE=shell docker compose -f "$COMPOSE_FILE" run --rm sandbox
    ;;
  -h|--help|help)
    usage
    ;;
  *)
    echo "test-sandbox: unknown profile '$profile'" >&2
    usage
    exit 64
    ;;
esac
