# Sandbox workers: current status

This directory contains two independent, default-off workers built from the same
authenticated HTTP pattern. They never fall back to each other, to the DeepAgents
sidecar, or to any host execution path.

## sandbox.v1 — fixed in-process inspection worker (`server.py`)

The opt-in `sandbox` Compose profile runs an authenticated HTTP worker. It accepts
sandbox.v1 requests with up to 32 control-plane-staged files (1 MiB aggregate)
and performs only fixed in-process `wc` or SHA-256 operations. It creates a fresh
private workspace, enforces caps/deadlines/cancellation, refuses symlinks and
special files, and removes the workspace before signing the result. It launches
no shell or child process and produces no artifacts. The existing sidecar is not
a worker and must not be used as a fallback.

The worker is not enabled by default. Compose gives it no host port or host
mounts; it runs non-root with a read-only root, dropped capabilities, resource
limits and only an internal network. The server-only Node control-plane wrapper requires a real staff session,
project membership and project/executable allowlists plus the master, VFS and
governance gates. It stages only published artifacts visible to the target
agent's rank. Its one-shot transport verifies signed response schema and never
retries or falls back. No route or model tool invokes the wrapper yet.

## sandbox.v2 — bounded per-run execution worker (`exec_server.py`)

The opt-in `sandbox-exec` Compose profile runs a second worker (Dockerfile
`exec` stage, image `rimora-sandbox-exec-worker:local`) implementing the additive
`sandbox.v2` contract for bounded agent coding and verification:

- **Per-run isolation.** Every run gets a fresh private worktree
  (`/tmp/sandbox-exec-jobs/exec-*` on a bounded tmpfs): a pristine read-only
  `baseline/` plus a writable `work/` copy with the candidate changes applied
  (`O_EXCL|O_NOFOLLOW` materialization, no `.git`, no symlinks or special files,
  no host mounts, no Docker socket). Symlinked directories, hardlinks and
  special files anywhere in the tree are refused. The workspace is removed on
  success, failure, timeout and cancellation, and a startup reconcile sweep
  deletes crash orphans.
- **Narrowly allowlisted toolchain, argv-only.** `toolchain.py` compiles the
  manifest (`typecheck`, `lint`, `test`, `build` at operator-pinned
  `/opt/rimora-toolchain/bin/*`, plus a bundled fixed-script `selftest`). The
  request can only select compiled tool ids (intersected with
  `SANDBOX_EXEC_ALLOWED_TOOLS` at startup) and pass arguments that survive
  `exec_contract.parse_exec`: flags must be exact entries of the per-tool
  allowlist; operands must be safe workspace-relative paths. No shell is ever
  used, the executable path is never request-controllable, and the worker is
  never a route through the host CLI (`TOOL_CLI_*`).
- **Zero control-plane secrets.** The worker container receives only
  `SANDBOX_EXEC_*` variables (its own HMAC keyring, project/tool allowlists,
  concurrency). Child processes get a fixed minimal environment
  (`PATH`, `LANG`, `HOME`, `TMPDIR`) — `os.environ` is never passed through.
  `exec_topology_probe.py` asserts no database, provider, GitHub, MCP, approval
  or v1-worker credentials exist in the container.
- **Default-deny network.** The `sandbox-exec-internal` Compose network is
  `internal: true`; the service publishes no host port and mounts nothing. The
  probe asserts DNS and direct egress (1.1.1.1, 169.254.169.254, 10.0.0.1) fail.
- **Resource limits, cancellation, deadlines.** Per-tool wall-clock caps from the
  compiled manifest plus a request-level overall deadline (1 s–600 s), bounded
  stdout/stderr capture (overflow dropped and flagged), bounded staged input
  (256 baseline files / 512 KiB each / 8 MiB total; 64 change files / 4 MiB),
  post-run worktree caps (4096 files / 32 MiB / 8 MiB per file), container
  `pids_limit: 64`, `mem_limit: 384m`, `cpus: 0.50`, and a 128 MiB tmpfs disk
  quota. Cancellation (`/v2/cancel`, authenticated, same nonce/timestamp binding
  as v1) or deadline expiry kills the whole process group (`start_new_session`,
  SIGTERM → SIGKILL after a 0.5 s grace), including orphaned grandchildren.
- **Bounded patch artifact.** On `succeeded`/`failed` runs the worker extracts a
  unified diff restricted to candidate-touched paths, with a manifest of touched
  paths (`added`/`modified`/`deleted` + line counts), a SHA-256 digest, and the
  bounded execution summary (the `checks` array). Caps: `maxPatchBytes`
  (≤1 MiB), `maxPatchFiles` (≤256). Fail closed (status `failed`, no artifact) on
  baseline mutation outside the candidate set, symlinks/special files, missing or
  resurrected candidate paths, cap overflow, or secret-shaped content that cannot
  be fully redacted. Staged content is text-only (NUL/control bytes and invalid
  UTF-8 are refused), so binaries are excluded by construction. Secret-shaped
  spans (token prefixes, JWTs, PEM blocks, Bearer values, secret-shaped
  assignments) are masked with `[masked]` (mirroring `redactMemory` in
  `src/lib/sdlc-harness/versioned.ts`) before the digest is computed.
- **Human-gated delivery.** The worker never pushes, merges, approves, flips
  flags, or releases; the artifact is review-only. `cr-graph` refusals are
  unchanged: autonomous `execute_implementation_code` is still refused with
  `p2_execution_blocked` even when the exec flags are on, and all 11
  autonomous-authority actions remain refused. The Node client
  (`src/lib/sdlc-harness/sandbox-exec-client.ts`) requires a real staff session
  plus `SANDBOX_EXEC_ENABLED === "true"` and
  `SANDBOX_EXEC_GOVERNANCE_ENABLED === "true"` (exact literals, default off),
  project allowlist + active-project and membership checks, and tool allowlist ∩
  compiled ids. Its one-shot transport (`sandbox-exec-transport.ts`) verifies the
  signed response schema, re-verifies the patch digest client-side, re-checks
  response bounds, and never retries or falls back. No route or model tool
  invokes the client yet.

Path/text rules exist twice on purpose: `exec_contract.py` (worker) and
`sandbox-exec-paths.ts` (control plane). They are kept in sync deliberately —
change one, change both, and let `tests/integration/sandbox-exec-governance.test.mjs` plus
`sandbox-worker/tests/test_exec_contract.py` pin the behavior.

## Verification

From the repository root, verify the implemented primitives:

```sh
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=sandbox-worker \
  python -m unittest discover -s sandbox-worker/tests -v
```

CI runs these tests on Python 3.12 (v1 and v2) and uploads `sandbox-verify-log`.
A green primitive-test result does not certify container isolation. The
Docker-backed CI jobs build both profiles, assert topology
(`scripts/sandbox-compose-check.py`, `scripts/sandbox-exec-compose-check.py`),
probe denied egress, and exercise signed health plus a full signed v2
execute→cleanup→patch path from inside the worker
(`topology_probe.py`, `exec_topology_probe.py`). Review the artifacts/logs
before any deployment decision. See
`docs/guides/sandbox-exec-operations.md` for the operator runbook and
`docs/adr/20261204T045606Z-adr-0007-sandbox-exec-per-run-isolation.md` for the
boundary decisions and known limitations.