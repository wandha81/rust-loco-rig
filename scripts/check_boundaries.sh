#!/usr/bin/env bash
# Hexagonal boundary lint (P2-1 enforcement from the PR-1 architecture review):
# the core services (the "inside" of the hexagon) must not import delivery or
# framework crates. Fails with a non-zero exit when the inward dependency rule
# is violated. Cheap by design; promotes to a Cargo workspace crate split later.
set -euo pipefail
cd "$(dirname "$0")/.."

CORE=(
  src/services/model.rs
  src/services/workflow.rs
  src/services/policy.rs
  src/services/gates.rs
  src/services/seal.rs
  src/services/ledger.rs
  src/services/tenancy.rs
)

if grep -nE 'use (loco_rs|axum|rig|sea_orm|sqlx|rusqlite|reqwest|hyper)' "${CORE[@]}"; then
  echo "BOUNDARY VIOLATION: core service(s) import a framework/delivery crate (see above)." >&2
  exit 1
fi

echo "boundaries OK: ${#CORE[@]} core modules are framework-free"
