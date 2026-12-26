# CR-20261225T000000Z: Next implementation — hardening & completion programme

**Status:** Approved

**Date:** 2026-12-25

**Branch:** assigned by the implementation session on a fresh branch after CR-20261224T000000Z merges (do not implement on the migration branch)

**ADR:** [ADR-2026-12-25-01](../adr/2026-12-25-next-implementation-architecture.md)

**Derived from:** [2026-12-25-next-implementation-backlog.md](../reviews/2026-12-25-next-implementation-backlog.md) · [2026-12-24-final-review.md](../reviews/2026-12-24-final-review.md)

**Predecessor (complete):** [CR-20261224T000000Z](./20261224T000000Z-clean-code-architecture-migration.md) · [slice ledger](./20261224T000000Z-clean-code-architecture-migration-ledger.md)

**Guardrails:** [AGENTS.md](../../AGENTS.md) · [docs/AI_CONTEXT.md](../AI_CONTEXT.md) (binding on every slice)

## 1. Purpose

Implement the remaining work identified by the final architecture review after the Clean Code
migration closed: host-side production verification (N0), session/HTTP hardening (N1),
conditional-capability safety (N2), reliability/observability completion (N3), tooling
application-layer completion (N4), and scheduled maintenance debt (N5). N6 items are future
separate CRs and are recorded here only to prevent scope creep.

This programme changes runtime behaviour where the review demands it, but it must not weaken any
frozen invariant of the completed migration (ADR-2026-12-25-01 §4): ratchets stay at zero, budgets
stay final, layer rules stay error-enforced, and the route surface stays frozen.

## 2. Current evidence and constraints

Verified at CR authoring (2026-12-25, HEAD `c497e6f`):

- Architecture: `lint:arch` **0 warnings / 0 errors**; `legacy-edges.json` and `legacy-sizes.mjs`
  both empty; freeze guard tests pin this (`tests/contract/architecture-freeze.test.mjs`).
- Tests: 233 pass (`npm test`); typecheck/lint/build green. Browser e2e (`npm run test:e2e`) and
  the production Docker image have **never been run** — the authoring sandbox has no Docker or
  browser runtime and no registry access.
- Logging: 159 `console.*` calls under `src/`; no `src/platform/logging` exists.
- Configuration: 252 `process.env` references across 97 files under `src/`; config leaves live in
  `src/platform/config/` (`ai`, `delegation`, `delegation-flags`, `observability`, `trace-spans`, `vfs`).
- Queue: `src/platform/db/process-lock.ts` implements acquisition **without a timeout bound**
  (no timeout/deadline logic present).
- Conditional capabilities (CLI/sandbox/sidecar/legacy remote execution) remain default-off;
  confinement and outcome semantics are the final review's P1-conditionals.
- GitHub Actions is intentionally disabled; local gates are the verification contract (AGENTS.md §3).
- Preserve route URLs, parameters, groups and public JSON contracts (C3) unless a separate
  contract review approves a change. Do not expand the external RASQ integration (C7).

## 3. Implementation scope

### In scope after approval

1. N0 host verification: production image build/smoke + Playwright run, with recorded outputs.
2. N1 session/HTTP hardening in owning features (identity revocation; JSON 401 at the delivery
   boundary; complete bounded JSON-shape validation via `platform/http` streamed reader).
3. N2 capability safety: OS-level per-run isolation for sandbox/CLI execution; transport-vs-execution
   outcome semantics for sandbox and legacy remote paths; enablement only via the N2.3 gate.
4. N3 reliability/observability: bounded queue acquisition; durable mutation limits; structured
   redacted `platform/logging` adopted per subsystem; typed `platform/config/env.ts` owned reads.
5. N4 tooling completion: application-layer use cases behind ports; `ToolExecutionServices` port-type
   relocation to its owning contract home.
6. N5 scheduled maintenance debt slices (assets, dependency-range policy, probe/log cleanup, editor config).
7. Contract/guard tests for every behaviour claimed, plus CR/ledger-style recording per slice.

### Out of scope or requiring a separate decision

- Enabling any conditional capability (requires the N2.3 recorded approval after N2.1/N2.2 evidence).
- Native Agentic Test Management feature and any RASQ expansion (N6 — separate CR; C7).
- `platform/auth` pure-leaf relocation as standalone churn (N6 — opportunistic only).
- Any route/URL/contract change (separate contract review, C3); any ratchet growth (forbidden, C1);
  any new global library/hub (C5); GitHub Actions adoption.

## 4. Work packages and exit evidence

| Work package | Scope | Required exit evidence |
| --- | --- | --- |
| **N0 — Host verification** | Build production image; smoke app + workers profile + telemetry; run Playwright e2e (tools console, staff/employee chat journeys) | Recorded build/smoke/e2e outputs in this CR; failures converted to N1+ slices or explicit disclosures — never silent claims |
| **N1 — Session & HTTP hardening** | Deliberate session revocation on password rotation (identity); JSON 401 for protected APIs (proxy + staff-access mapping); complete bounded JSON-shape validation (presence bodies, tools top-level null) | Focused tests: revocation matrix, 401 JSON shape per API class, malformed-body matrix (null/array/oversized/split-chunk); route surface unchanged |
| **N2 — Capability safety** | OS-level per-run isolation (fs/UID/network) for sandbox/CLI; outcome semantics separating transport acceptance from execution success in sandbox + legacy remote paths | Escape/abuse tests (intermediate symlink, sequential-tool abuse) fail closed; outcome matrix tests (failed/cancelled/timed-out/succeeded); capabilities still default-off |
| **N3 — Reliability & observability** | Bounded acquisition in `process-lock` with deterministic tests; durable employee mutation limits; `platform/logging` structured redacted logger migrated per subsystem; typed `platform/config/env.ts` owning all reads | Queue contention/timeout tests; restart-durable limit tests; per-subsystem `console.*` grep gates + log-shape contracts; `process.env` confined to owned config leaves |
| **N4 — Tooling/AI completion** | Application-layer use cases (submit/approve/execute/map) extracted from tooling infrastructure engines behind ports; `ToolExecutionServices` type relocated to owning contract home | Existing bound/unbound port tests green; unbound contexts fail closed; `lint:arch` 0/0 maintained |
| **N5 — Maintenance debt** | Avatar GLB payload trim/lazy-load; Drizzle range pinning policy; 404/crash-log cleanup; demo-probe visibility; Python-suite locality; `.nvmrc`/`.editorconfig` | Per-item slice evidence; independently schedulable; no invariant movement |

### 4.1 Work-package checklist (living)

Check a box only when that work package's §4 exit evidence is recorded in the same commit or pull
request. Every unchecked work package still requires the §10 approvals before implementation starts.
Per-slice entries append here in the established style (commit hash, scope, exact gate results),
and structured one-line rows belong in a ledger companion created at first slice landing.

- [ ] **N0 — Host verification** — **Skipped by user instruction (2026-12-25; confirmed in round 2: any production-related issue needs a new review session)**: all Docker-related enhancement and testing excluded. Sandbox has no `docker`. No N0 evidence exists; **no production-readiness claim may be made** until N0 host evidence exists. Excludes N0.1/N0.2 and `npm run test:e2e`.
- [x] **N1 — Session & HTTP hardening** — N1.2 `aa2c5bb`/`71ddbc6`; N1.3 `d9fbb54`/`cc745c3`; N1.1 evidence `be50113` (revocation already existed; proof added). Complete for the stated scope.
- [x] **N2 — Capability safety** — N2.2 `dfd24f8`/`aeb8f40`; N2.1 `83f351b`/`5979467`/`869656d`/`9efa3db` (8/8 escape tests run for real against bubblewrap 0.13.1 built in-sandbox; caveat in §11). N2.3: enablement **approved by user (2026-12-25)**; full flag list in §11.1. Code defaults unchanged (default-off) except the `CEO_TOOLS_ENABLED` conflict in §11.5.
- [x] **N3 — Reliability & observability** — **Closed 2026-12-25 by user confirmation (§11.20).** — Partial. N3.1 `3ce9061`; N3.2 `1a01a67`/`5a840a7`; N3.3 `abd4723`/`26be7a2`/`d41678b`/`4225956` (120 server calls migrated; 14 `console.*` postponed, §11.4); N3.4 `912c9a3`, `8d6b79c`, `bcd0293`, `38d0545`, injection `84947bc` (domain/shared now injected, §11.3); typed schema + warn-only startup validation `2fda382` (§11.7). Residual: whole-object seams, `NEXT_PUBLIC_*` literal reads, `instrumentation.ts` (§11.7).
- [x] **N4 — Tooling/AI completion** — **Closed 2026-12-25 by user confirmation (§11.20).** — Partial. N4.1 slice 1 `9ec44f3`/`d398f94` (submission rules); slice 2 `449c501` (direct-run refusal order, pure); slice 3 `72161a5` (submission planning, replay verdict, approval timing / self-approval / hash rules, pure). N4.2 and N4.3 decided, no change (§10). N4.1 slice 4 `788833c`/`e5a9bfa` (execution result rejection, terminal outcome); slice 5 `6898b2b`/`d92d490` (human approval decision sequence as application use case `decideToolApproval` behind a port; §11.14); slice 6 `aecaba2` (outcome DTO projection as application `toToolOutcomeView`; §11.15). slice 7 `c3e96ff` (execution deadline and abort as application `runWithDeadline`, timers injected; §11.16). slice 8 `4ad5b49` (`direct-run.ts` use case as application `runDirectToolEngine` behind `DirectRunPort`; §11.17). **Still open:** none in N4.1 (see §11.10 for what stays in infrastructure by design: the read model, prompt, provider call, env reads, `directToolsFor`).
- [x] **N5 — Maintenance debt** — **Closed 2026-12-25 by user confirmation (§11.20).** — Partial. N5.2 `59ad0c8`/`bd3c119`; N5.3/N5.4 `4625f32`/`a61057d`; N5.5 `f1b129f`/`0251c4a`; N5.6 `a96a7ca`. **N5.1 lazy-load `29566e3` (user decision, §11.12/§11.13)**; the re-export path stays blocked (§11.9, §11.11). Avatar GLB files are unchanged and still ship in `public/glb/`.

## 5. Slice-specific requirements

### 5.1 N0 — Host verification

- Build the production image from the repo `Dockerfile`; smoke-start app, workers profile and
  telemetry; exercise meeting/delegation worker one-shots in-image; record commands + outputs verbatim.
- Run `npm run test:e2e`; ensure journeys cover the tools console and staff/employee chat (extend
  coverage only via failing-then-fixed evidence, not speculative journeys).
- Any failure found becomes an N1+ slice or an explicit disclosure in §4.1 — never a silent pass.

### 5.2 N1 — Session & HTTP hardening

- Identity owns revocation policy: password rotation deliberately revokes other sessions; the
  current session's continuity semantics are explicit and tested either way.
- Delivery mapping owns status shape: protected APIs return JSON 401; page navigation redirects
  remain HTML. No policy logic in `src/proxy.ts` or route handlers beyond mapping.
- Presence and tools bodies validate complete JSON shapes through the streamed bounded reader
  (`platform/http/request-body` lineage, slice 3n); top-level `null`/non-object bodies are refused
  with the existing error vocabulary. Employee browser chat state is already account-scoped (WP1) — do not regress it.

### 5.3 N2 — Capability safety

- Lexical argv screening may remain as defence-in-depth but is never the confinement mechanism;
  confinement is OS-level per-run isolation (filesystem view, UID, network policy).
- Intermediate-symlink and sequential-tool abuse cases are required tests, written as real escapes.
- Transport acceptance and execution success are distinct, named outcomes in sandbox routes and
  legacy remote execution; failed/cancelled/timed-out results never surface as `ok`/`applied` success.
- Flags stay default-off; flipping any flag requires the recorded N2.3 approval referencing the
  passing evidence above.

### 5.4 N3 — Reliability & observability

- `process-lock` acquisition gains a bounded wait with deterministic contention tests; callers keep
  identical outcomes under no contention.
- Employee mutation limits persist durably (database-backed), surviving process restart.
- `platform/logging` provides structured JSON logs with redaction + trace correlation behind an
  injected port; subsystems migrate one at a time (159 `console.*` calls at authoring) — no god module,
  no big-bang rewrite, grep gates per migrated subsystem.
- `platform/config/env.ts` owns typed definitions/validation; all 252 `process.env` refs migrate to
  owned reads per area. Documented per-call flag semantics (trace-span gate, VFS) are preserved or
  explicitly changed with tests — never silently cached at startup. No ratchet-hiding exclusions.

### 5.5 N4 — Tooling/AI completion

- Submission/approval/execution/outcome-mapping become application use cases behind ports;
  infrastructure keeps stores/adapters; orchestrator/direct-run engines shrink accordingly.
- `ToolExecutionServices` moves from `src/ai/tools/contracts` to its owning contract home
  (tooling domain or `platform/ai/contracts`) with the facade surface retired cleanly.
- One execution-result vocabulary across chat, MCP, direct tools and workers (completes review decision 07).

### 5.6 N5 — Maintenance debt

- Each debt item is its own small slice with its own evidence; none may borrow against frozen
  invariants (e.g. GLB work must not raise UI budgets or import server code into client bundles).

### 5.7 N6 — Future separate CRs (recorded, not scheduled here)

- Native Agentic Test Management on `features/retrieval` contracts: fail-closed evidence
  (incomplete/malformed evidence never yields a passing verdict), provenance + completeness and
  unknown-status preservation; external RASQ not expanded.
- `platform/auth` pure-leaf relocation (`credential-rules`, `ceo`, `bootstrap-rules`,
  `operator-wording` → identity/workspace per target §9.5): opportunistic only, when a touching
  change already opens those leaves.

## 6. Acceptance criteria

- [ ] N0 evidence recorded: production image builds and smokes (app, workers, telemetry) and the Playwright suite runs — with actual outputs, or failures converted to tracked slices/disclosures.
- [ ] Password rotation deliberately revokes other sessions; protected APIs return JSON 401; presence/tools bodies pass complete bounded shape validation — all with focused tests.
- [ ] Sandbox/CLI confinement is OS-level per-run isolation; symlink/sequential abuse tests fail closed; sandbox and legacy-remote outcomes distinguish acceptance from execution success in tests; capabilities remain default-off absent N2.3 approval.
- [ ] Queue acquisition is bounded with deterministic tests; employee mutation limits are durable; structured redacted logging is adopted per subsystem (console grep gates); every `process.env` read sits in an owned config leaf.
- [ ] Tooling use cases live in the application layer behind ports; the services port type sits in its owning contract home; bound/unbound execution semantics unchanged and tested.
- [ ] Frozen invariants intact at closeout: ratchets empty, budgets unchanged, cruiser rule set intact, route surface byte-identical to programme start, `lint:arch` 0 warnings / 0 errors.
- [ ] Every slice recorded (CR §4.1 entry + commit pair + PR update) with exact gate results; every session report ends with changes summary + next implementation execution (AGENTS.md reporting rule).

## 7. Verification matrix

Run the checks appropriate to the changed slice; record exact command and result, never inferred.

| Evidence | Command or procedure |
| --- | --- |
| Type checking | `npm run typecheck` |
| Lint (incl. budgets) | `npm run lint` |
| Architecture rules + freeze | `npm run lint:arch` (must stay 0/0) + `npm test` freeze guards |
| Local Node suite | `npm test` |
| Focused contract tests | `node --conditions=react-server --import ./scripts/register-app-loader.mjs --test <actual-focused-test-file>` |
| Next.js build | `npm run build` |
| Production image (N0) | `docker build` + compose smoke (app/workers/telemetry) on a Docker host — outputs recorded verbatim |
| Browser journey (N0) | `npm run test:e2e` with Playwright runtime available |
| Worker runtime | In-image one-shots (`meeting:worker:once` etc.) + supervisor drain, recorded |

The authoring sandbox lacks Docker/browser runtimes and registry access; N0 therefore requires the
§10 host approval. A sandbox that cannot run N0 records the attempted commands and their actual
failure output, then proceeds with code slices — it never claims an unrun pass.

## 8. Rollout and rollback

1. One work package at a time on the session branch; N5 items may interleave, N6 never.
2. Slice = smallest reversible change with its guard/contract tests in the same commit set;
   behaviour-preserving refactors precede behaviour changes within a slice.
3. Schema/data changes (durable limits, session store) include migration + rollback note + tests.
4. If a slice fails its gates, revert that slice; never loosen a ratchet/budget/rule to land it.
5. Stop and report (changes summary + next execution + blockers) before starting the next slice
   whenever approval, tests, or host evidence is incomplete.

## 9. Related findings requiring explicit disposition

Not permission to bundle into unrelated slices; handle in their owning WP above or a separate CR:

- AI-generated documentation/diagrams accuracy (mermaid exports in feature UI) — verify when touched; not a programme driver.
- Large avatar GLB payload economics beyond N5's trim/lazy-load scope.
- Python suite expansion/locality beyond documenting invocation (N5 covers locality documentation only).

## 10. Approval and next implementation execution

Manual approval must explicitly record:

- [x] ADR-2026-12-25-01 accepted (decisions in §2 of the ADR). Approved by user via ask_user.
- [x] This CR approved (scope N0–N5, acceptance §6, verification §7). Approved by user via ask_user; N0 excluded later by user instruction (see below).
- [x] N0 host environment: **explicitly deferred by user instruction (2026-12-25)** ("Skipp all docker related enhancement and testing"). Disclosure accepted by the user; no host is named. Production readiness is **not** claimed.
- [x] N2.3 capability enablement: **approved by user (2026-12-25), after N2.1/N2.2 evidence.** Scope = the 54 flags in §11.1, recorded in full. Enablement is a per-deployment configuration act; this change does not flip any code default and does not set any flag in the sandbox.
- [x] Any route/contract change, if proposed mid-programme: separate contract review (default: none). None proposed; N5.1 re-export approved (§11.2) and does not change any route or public contract.

**Next implementation execution after approval:** N0 host verification first (record outputs; convert
failures into slices). If no Docker host is available in the session sandbox, record the attempted
commands and actual failure output in §4.1, disclose N0 as deferred-to-host, and proceed to N1
slices — code work does not dependency-block on N0, but no production-readiness claim may be made
until N0 evidence exists. Recommended first code slice after N0: N1.2/N1.3 (JSON 401 + body
validation — smallest, delivery-boundary only), then N1.1 (revocation), then N2.2 (outcome semantics
before isolation mechanics), then N2.1, then N3 in subsystem slices. Use
[arena-implementation-prompt-hardening.md](../architecture/arena-implementation-prompt-hardening.md)
for the implementing session; every session report must end with (a) summary of changes and
(b) next implementation execution.

**Slice log (living, appended per slice):**

- **Decisions recorded (2026-12-25, end of queue pass):**
  - **N2.3 (capability enablement) — DECIDED: not enabled; approval still pending.** All capability flags stay default-off
    (`TOOL_CLI_ENABLED`, `TOOL_HTTP_ENABLED`, `TOOL_GITHUB_ENABLED`, `SANDBOX_EXEC_ENABLED`, and the rest). The standing
    "approve all recommendations" instruction is **not** treated as the separate N2.3 enablement approval; enabling a
    capability needs an explicit, named request.
  - **N4.2 (relocate `ToolExecutionServices`) — DECIDED: no move.** The port is owned by `ai/tools/contracts.ts` (the AI
    side defines the port, the tooling feature implements it). The backlog suggested the tooling domain or `platform/ai`;
    moving it there would reverse ownership and add `ai → features` edges, and the contract already imports feature input
    types. Recorded as a deviation from the backlog wording, for owner review.
  - **N4.3 (narrow `platform/ai` barrel) — DECIDED: not applicable.** `src/platform/ai/index.ts` does not exist and nothing
    imports `@/platform/ai`. Creating an unused barrel would add surface with no consumer.
  - **N5.1 (avatar GLB payloads, 11.7 MB ×2) — DEFERRED with evidence.** The GLBs are generated by
    `scripts/generate-employee-avatars.mjs`, which needs the raw Rocketbox FBX/TGA assets (not in the repo). A re-export
    cannot be verified visually in this sandbox. Recommendation for a later slice: re-export with 512px textures and
    lazy-load per room, after a visual check on a host. Backlog note already assigns it to the workspace office slices.
  - **N3.4 residuals — DECIDED: keep raw.** `domain/` and `shared/` reads stay raw because `domain-pure` and `shared-pure`
    forbid their `platform/config` imports. Resolving them needs env injection from the application layer.
- **N0 attempt (2026-12-25, sandbox)** — *blocked, deferred-to-host (approved disclosure).* `docker version` → `bash: line 1: docker: command not found`. Image build, workers smoke, telemetry smoke and `npm run test:e2e` were **not run**; no N0 evidence exists. No production-readiness claim is made.
- **Baseline before N1.2 (branch `arena/44eec408-rimora`, base `1a6062f`)** — `npm run typecheck` exit 0; `npm run lint` exit 0; `npm run lint:arch` → `dependency-cruiser: 1297 modules, 6203 dependencies, 0 warnings, 0 errors`; `npm test` → 233 pass / 0 fail.
- **N1.2 — impl `aa2c5bb`** — scope: `src/proxy.ts` (delivery mapping: unauthenticated non-public `/api/*` → JSON 401 `{error:"unauthorized"}`; pages keep the 307 to `/login`; public API paths unchanged). Probe before the change: `GET /api/sandbox-exec/runs` unauthenticated → 307 `/login?next=...`. Test: `tests/unit/proxy/proxy-api-401.test.mjs` (4 tests: API 401 JSON shape, page redirect + path-only `next`, authenticated pass-through, public API not 401). Route-level `staffApiAccess` unchanged. Ratchets untouched (`legacy-edges.json`, `legacy-sizes.mjs`). Route URLs/contracts unchanged.
  - Gates: `typecheck` exit 0 · `lint` exit 0 · `lint:arch` 0 warnings / 0 errors (1297 modules, 6203 deps) · `test` 237 pass / 0 fail (233 + 4 new) · `build` exit 0 (Next.js production build, `ƒ Proxy (Middleware)` present).
- **N0 — skipped per user instruction (2026-12-25):** all Docker-related enhancement and testing
  (image build/smoke, `npm run test:e2e`) is excluded from this programme until the user reinstates it.
  Prior attempt recorded above (`docker: command not found`). No N0 evidence exists.
- **N1.3 — impl `d9fbb54`** — scope: `src/app/api/employee/presence/route.ts` (POST body through the
  streamed bounded reader; 413 on oversize including chunked bodies; 400 on malformed JSON);
  `src/app/api/tools/route.ts` + `src/features/tooling/domain/direct-contract.ts`
  (`parseDirectRunBody`: top-level null/array/scalar → 400 `Invalid request.`; previously a TypeError → 500).
  Tests: `tests/unit/platform/http/request-body.test.mjs` (6), `tests/unit/features/tooling/direct-run-body.test.mjs` (2),
  `tests/contract/n1-3-body-contracts.test.mjs` (2).
  - Gates: `typecheck` exit 0 · `lint` exit 0 · `lint:arch` 0 warnings / 0 errors (1297 modules, 6204 deps; +1 allowed edge presence→platform/http) · `test` 247 pass / 0 fail (237 + 10 new) · `build` exit 0.
  - Ratchets: `legacy-edges.json` / `legacy-sizes.mjs` untouched (empty). Route URLs and JSON contracts unchanged (existing status codes and messages reused).
- **N1.1 — evidence commit `be50113`** — scope: no production source changed. Probe confirmed the
  behaviour already exists: `credentials.changeWorkspacePassword` revokes every open session of the
  account inside the same transaction, and `application/auth.ts` issues a fresh session only after a
  successful change. This slice adds the missing proof. Tests:
  `tests/integration/features/identity/password-rotation-revocation.test.mjs` (4, scratch SQLite migrated
  with app migrations: other sessions revoked, other accounts untouched, refused rotations revoke nothing,
  earlier revocations not overwritten) and `tests/unit/features/identity/password-rotation-session.test.mjs`
  (3, continuity ordering and fault path).
  - Gates: `typecheck` exit 0 · `lint` exit 0 · `lint:arch` 0 warnings / 0 errors (1297 modules, 6204 deps) · `test` 254 pass / 0 fail (247 + 7 new) · `build` exit 0.
  - Ratchets: `legacy-edges.json` / `legacy-sizes.mjs` untouched (empty). Route surface unchanged.
- **N2.2 — impl `dfd24f8`** — scope: (a) legacy remote execution: `features/approvals/application/execute.ts`
  returns `kind: "failed"` when the action throws (was `"applied"`); `features/approvals/infrastructure/execution.ts`
  type updated; `app/api/notify/email/route.ts` answers 502 `{ok:false,error:"execution_failed"}` for it
  (was `ok:true`) — a deliberate public-JSON correction of a failure response, approved by CR §5.3.
  (b) sandbox runs: `features/delivery/domain/run-outcome.ts` (pure `sandboxRunOutcome`): only `succeeded` is
  `ok:true`; `failed` 422, `cancelled` 409, `timed_out` 504, unknown 502 (fail closed); the route keeps the
  review-only detail in the failure body. Route POST was over the 80-line budget after the change; response
  building was extracted to a top-level `runResponse` helper (budget not raised).
  Tests: `tests/unit/features/approvals/remote-execution-outcome.test.mjs` (4), `tests/unit/features/delivery/sandbox-run-outcome.test.mjs` (3), `tests/contract/n2-2-outcome-contracts.test.mjs` (3).
  Note: the legacy job vocabulary has no `cancelled`/`timed_out` states; those exist only in the sandbox transport.
  - Gates: `typecheck` exit 0 · `lint` exit 0 (after the helper extraction) · `lint:arch` 0 warnings / 0 errors (1298 modules, 6205 deps; +1 module, +1 dep for the delivery domain import) · `test` 264 pass / 0 fail (254 + 10) · `build` exit 0.
  - Ratchets: `legacy-edges.json` / `legacy-sizes.mjs` untouched (empty). Capabilities remain default-off; no flag changed.
- **N2.1 (partial) — impl `83f351b`** — mechanism chosen by the user: bubblewrap per run. Scope landed:
  `platform/isolation/bwrap-argv.ts` (pure argv: `--unshare-all --clearenv`, only the toolspace root bound rw,
  read-only system trees, private proc/dev/tmp, explicit `--` separator; refuses escaping cwd or non-bare commands);
  `ai/tools/adapters/cli.ts` refuses unless `TOOL_CLI_ISOLATION=bwrap` (authorize and execute) and spawns through the
  wrapper (`TOOL_CLI_BWRAP_PATH`, default `bwrap`); a missing wrapper is a denial, never an unconfined run. Lexical
  argv screening stays as defence-in-depth. CLI flag `TOOL_CLI_ENABLED` remains default-off.
  Tests: `tests/unit/platform/isolation/bwrap-argv.test.mjs` (4 pure), `tests/integration/features/tooling/cli-isolation-escape.test.mjs`
  (3 real-escape tests **skipped** here, plus 2 gate tests run).
  **N2.1 is NOT complete and NOT evidenced:** bubblewrap could not be run in this sandbox. Attempt: `bwrap` absent; built
  bubblewrap 0.13.1 from the GitHub release via a venv meson/ninja; configure failed (`libcap` headers absent, only
  `libcap.so.2` runtime present; apt has no package index). User namespaces do work (`unshare -Ur`). The mount list is
  therefore unverified at runtime. Required to close N2.1: run `npm test` (escape tests un-skipped) on a host with `bwrap`.
  - Gates: `typecheck` exit 0 · `lint` exit 0 · `lint:arch` 0 warnings / 0 errors (1299 modules, 6206 deps; +1 platform module) · `test` 270 pass / 0 fail / 3 skipped (264 + 9 new, 3 skipped) · `build` exit 0.
  - Ratchets: `legacy-edges.json` / `legacy-sizes.mjs` untouched (empty). Capability flags unchanged (default-off).
- **N3.1 — impl `3ce9061`** — `platform/db/process-lock.ts`: bounded acquisition. `maxWaiters` 64 (saturation → `ProcessLockSaturated` immediately); `acquireTimeoutMs` 5000 (waiter timeout → `ProcessLockTimeout`). A timed-out waiter keeps its place in order so writes never overlap. Uncontended path unchanged. Tests: `tests/unit/platform/db/process-lock.test.mjs` (6, deterministic). Callers (identity rate limit, legacy approvals transaction lock) now surface a bounded error under extreme contention instead of waiting forever.
  - Gates: typecheck 0 · lint 0 · lint:arch 0/0 (1299 modules, 6206 deps) · test 276 pass / 0 fail / 3 skipped · build 0.
- **N5.6 — impl `6ebdc46`** — `.nvmrc` (22) and `.editorconfig` (UTF-8, LF, final newline, markdown trailing spaces kept). Contract test `tests/contract/n5-tooling-config.test.mjs` (2). Node is already pinned by `engines.node >=22`.
  - Gates: typecheck 0 · lint 0 · lint:arch 0/0 · test 278 pass / 0 fail / 3 skipped · build 0.
- **N3.2 — impl `1a01a67`** — employee mutation limiters moved from process-local `Map`s to the identity durable
  fixed-window slot (`takeRateLimitSlot`, SQLite `rate_limit_buckets`): presence 120/min, smart-workstation fallback
  30/min, swarm 12/min (same limits and windows). A storage failure denies (existing identity contract).
  Tests: `tests/integration/features/employee/employee-mutation-limits.test.mjs` (4; includes a **real restart**: a separate
  process reads the exhausted window from the shared database) and `tests/contract/n3-2-employee-limits.test.mjs` (3).
  - Gates: typecheck 0 · lint 0 · lint:arch 0/0 (1299 modules, 6209 deps; +3 dependency edges to the identity barrel) · test 285 pass / 0 fail / 3 skipped (278 + 7) · build 0.
  - Ratchets: untouched (empty). Route URLs and JSON contracts unchanged (429 bodies identical).
- **N2.1 — evidence commit `869656d`** — bubblewrap 0.13.1 built in-sandbox: libcap headers from the GitHub mirror
  `Distrotech/libcap` (static `libcap.a`, `libcap.pc` in a temp dir), meson/ninja from a venv. The escape suite now runs
  for real against the binary (`TOOL_CLI_BWRAP_PATH`): **8 pass, 0 skipped**. Covered: intermediate file symlink, intermediate
  directory symlink (host tree listing), absolute and parent-relative args (refused before spawn), isolation-off and missing-wrapper
  denials, plus two controls (confined read of an in-toolspace file succeeds; the same secret is readable unconfined).
  Verified reason for refusal: `cat: dir-escape/host.txt: No such file or directory` inside the view.
  Disclosure: the "sequential-tool abuse" case is covered as a planted symlink (the effect of a prior tool); a true two-tool
  sequence needs an allowlisted link-maker and is not added. CLI remains default-off (`TOOL_CLI_ENABLED`); N2.3 enablement not approved.
  - Gates (with `TOOL_CLI_BWRAP_PATH` set): typecheck 0 · lint 0 · lint:arch 0/0 (1299 modules, 6209 deps) · test 292 pass / 0 fail / 0 skipped · build 0.
- **N3.3 (partial) — impl `abd4723`** — `platform/logging/logger.ts`: structured logger (one redacted JSON line per entry;
  reuses `shared/redaction` secret-key and credential-shape rules; depth-capped; bounded strings; errors as name + redacted
  message, no stacks; injected sink, default stderr). `app/api/tools/route.ts` migrated (both `console.error` calls →
  `createLogger('tools.route')`). Contract gate `tests/contract/n3-3-logging-contracts.test.mjs` (MIGRATED ratchet, only grows).
  Tests: `tests/unit/platform/logging/logger.test.mjs` (6) + contract (1).
  **Open:** 157 `console.*` calls remain across `src` (≈40 files); migration continues per subsystem.
  - Gates: typecheck 0 · lint 0 · lint:arch 0/0 (1300 modules, 6211 deps) · test 299 pass / 0 fail / 0 skipped · build 0.
- **N3.3 (continuation) — impl `d41678b`** — codemod converted 120 server-side `console.*` calls across 67 files to
  `createLogger` (info/debug → stdout, warn/error → stderr, as before). Logger sink now receives the level. Excluded by
  design: `.tsx`/UI, `application/`, `domain/`. Ratchet `tests/contract/n3-3-logging-contracts.test.mjs` now gates 67 files.
  **Remaining:** 14 strict `console.*` call sites in 12 files, all in excluded layers (verify with the ratchet grep).
  - Gates (with `TOOL_CLI_BWRAP_PATH` set): typecheck 0 · lint 0 · lint:arch 0/0 (1300 modules, 6278 deps) · test 365 pass / 0 fail / 0 skipped · build 0.
- **N3.4 (slice 1) — impl `912c9a3`** — new owned leaf `platform/config/tool-flags.ts` (harness `"1"`, capability
  `"1"` via a Map table, SDLC delegation master `"true"`). `ai/tools/policy.ts` now reads no `process.env`; semantics
  unchanged and default-off. Tests: `tests/unit/platform/config/tool-flags.test.mjs` (4, literal + unknown-name cases);
  ratchet `tests/contract/n3-4-env-contracts.test.mjs` (MIGRATED=[policy.ts]).
  **Open:** ~245 `process.env` references remain in ~96 files; migrated per owning feature in later slices.
  - Gates (with `TOOL_CLI_BWRAP_PATH` set): typecheck 0 · lint 0 · lint:arch 0/0 (1301 modules, 6279 deps) · test 370 pass / 0 fail / 0 skipped · build 0.
- **N3.4 (slice 2) — impl `6c7f1ea`** — capability and harness switches (`TOOL_*_ENABLED`, `TOOL_HARNESS_ENABLED`) now read
  only through `platform/config/tool-flags.ts` in 10 files (tool adapters, tooling infrastructure, delivery composite
  backend). Same literals and defaults. Ratchets: per-file MIGRATED list (fully migrated files) plus a repo-wide test that no
  TOOL flag is read from `process.env` outside `platform/config`.
  - Gates (with `TOOL_CLI_BWRAP_PATH` set): typecheck 0 · lint 0 · lint:arch 0/0 (1301 modules, 6289 deps) · test 376 pass / 0 fail / 0 skipped · build 0.
- **N3.4 (slice 3) — impl `8d6b79c`** — `platform/config/env.ts`: `envTrimmed(name)` (= `(process.env[n] ?? "").trim()`) and
  `envIsLiteral(name, literal)` (= `process.env[n] === literal`). 27 non-domain files migrated (36 trim reads, 26 literal
  compares, `typeof` checks excluded). **Domain files kept raw**: `domain-pure` forbids domain→platform/config imports; the
  three domain edits were reverted (`knowledge/domain/skill.ts`, `meetings/domain/meeting.ts`, `projects/domain/creation.ts`).
  Resolving them needs an env-injection design (application layer passes values in), not a rule change. Ratchet:
  repo-wide test in `tests/contract/n3-4-env-contracts.test.mjs` (domain/ excluded).
  - Gates (with `TOOL_CLI_BWRAP_PATH` set): typecheck 0 · lint 0 · lint:arch 0/0 (1302 modules, 6313 deps) · test 377 pass / 0 fail / 0 skipped · build 0.
- **N3.4 (slice 4) — impl `bcd0293`** — `envValue(name)` (= `process.env[name]`): every raw `process.env.NAME` / `process.env[key]`
  read outside `platform/config`, `domain/`, `shared/` now goes through the owned boundary (about 40 files). Exempt on
  purpose: `NEXT_PUBLIC_*` (Next inlines only literal reads), assignments (`??=`), whole-object defaults (`env = process.env`
  test seams), and `instrumentation.ts` (Next-owned). **Still raw by design:** `domain/` (3 files earlier) and `shared/`
  (`approval-approvers.ts`): `domain-pure` / `shared-pure` forbid platform/config imports; resolving needs env injection from
  the application layer, not a rule change. Broad ratchet in `tests/contract/n3-4-env-contracts.test.mjs`.
  **Honest status:** this centralises reads behind one owned accessor and gates them. It does NOT yet add a typed schema or
  startup validation (the backlog's `env.ts` definitions); that is the next N3.4 step.
  - Gates (with `TOOL_CLI_BWRAP_PATH` set): typecheck 0 · lint 0 · lint:arch 0/0 (1302 modules, 6349 deps) · test 378 pass / 0 fail / 0 skipped · build 0.
- **N3.4 (injection) — impl `84947bc`** — `domain/` and `shared/` no longer read `process.env`. Values are injected by
  callers (design: §11.3). Changed functions: `toolApproverEmails`, `isConfiguredToolApprover`, `skillsDisclosureEnabled`,
  `deepAgentMeetingsEnabled`, `meetingHitlExpiryHours`, `meetingHitlExpiryMs`, `meetingHitlExpiresAt(env, now?)`,
  `projectCreateRequiredFields`, `missingProjectCreateFields(params, required)`, `buildProjectCreateLink(params, env)`,
  `normalizeVerificationPolicy`, `officeBotMovement(raw)`, `officeBotAlwaysOn(raw)`, `chatQuickResponses(env)`.
  `buildSystemPrompt` (chat and employee) takes required `discloseSkills` and `officeAlwaysOn` (no hidden defaults).
  `NEXT_PUBLIC_*` literal reads moved to the UI components that render them (Next inlines literal reads only).
  Tests: `tests/unit/domain/env-injection.test.mjs` (4). Ratchet `tests/contract/n3-4-env-contracts.test.mjs` now covers `domain/`
  and `shared/` with no exclusion.
  - Gates (with `TOOL_CLI_BWRAP_PATH` set): typecheck 0 · lint 0 · lint:arch 0/0 (1304 modules, 6368 deps) · test 395 pass / 0 fail / 0 skipped · build 0.
- **N3.4 (slice 5) — impl `38d0545`** — `REGISTERED_ENV_NAMES` (162 names) in `platform/config/env.ts`: a reviewable name
  registry, not a typed schema. Contract test fails if a literal name read through the boundary is unregistered. Startup
  validation is **not** added (would change boot behaviour; needs its own decision).
  - Gates (with `TOOL_CLI_BWRAP_PATH` set): typecheck 0 · lint 0 · lint:arch 0/0 (1302 modules, 6349 deps) · test 379 pass / 0 fail / 0 skipped · build 0.
- **N4.1 (slice 1) — impl `d398f94`** — `features/tooling/application/submission-rules.ts`: envelope validation and the
  idempotent identity check moved out of `infrastructure/orchestrator.ts` into a pure application module (source predicate
  injected as a port; no `ai/`, db or infrastructure import). Messages and behaviour unchanged. Tests:
  `tests/unit/features/tooling/submission-rules.test.mjs` (5). **Partial:** approval, execution and outcome use cases and the
  `direct-run.ts` engine still live in infrastructure; N4.1 is not complete.
  - Gates (with `TOOL_CLI_BWRAP_PATH` set): typecheck 0 · lint 0 · lint:arch 0/0 (1303 modules, 6350 deps) · test 384 pass / 0 fail / 0 skipped · build 0.
- **N5.2 — impl `59ad0c8`** — pin policy: prerelease dependencies are exact. `drizzle-orm` and `drizzle-kit` pinned to
  `1.0.0-rc.5-ab785fc` (the version the lockfile already resolved). Lockfile changed at the two root spec lines only; a
  `npm install --package-lock-only` attempt churned unrelated entries and was reverted. Contract `tests/contract/n5-dependency-pins.test.mjs` (2).
  - Gates (with `TOOL_CLI_BWRAP_PATH` set): typecheck 0 · lint 0 · lint:arch 0/0 (1303 modules, 6350 deps) · test 386 pass / 0 fail / 0 skipped · build 0.
- **N5.5 — impl `f1b129f`** — Python suite locality: the root README documents both suites. Verified by running them:
  sidecar `PYTHONPATH=. python -m pytest tests` (25 passed, CPython 3.11, `requirements-dev.lock` with `--require-hashes`);
  sandbox-worker `python -m pytest tests` (52 passed). These run outside `npm test` by design. Removed the stale hard-coded
  Node test count from the README. Contract `tests/contract/n5-python-suites.test.mjs` (2).
  - Gates (with `TOOL_CLI_BWRAP_PATH` set): typecheck 0 · lint 0 · lint:arch 0/0 (1303 modules, 6350 deps) · test 388 pass / 0 fail / 0 skipped · build 0.
- **N5.3 / N5.4 — impl `4625f32`** — N5.3: added `src/app/not-found.tsx` (server-rendered 404; the app had none). `error.tsx`
  keeps its client-side `console.error`: it is a client component and the structured logger is server-only (out of scope).
  N5.4 (demo-mode probe visibility): already satisfied, no feature change: staff layout derives `demoMode` from the access
  probe and `AppShell` renders the demo banner. Pinned by `tests/contract/n5-ops-surface.test.mjs` (3).
  - Gates (with `TOOL_CLI_BWRAP_PATH` set): typecheck 0 · lint 0 · lint:arch 0/0 (1304 modules, 6351 deps) · test 391 pass / 0 fail / 0 skipped · build 0 (`/_not-found` route generated).

## 11. Decision records (2026-12-25)

Recorded before action, per the instruction to document every decision in the CR.

### 11.1 N2.3 — capability enablement: approved flag list (full, 54 flags)

Approval: user, 2026-12-25 (\"N2.3 capability enablement is approved. Record the full capability list in the CR\").
The list was generated from the code (`grep` of every `*_ENABLED` literal and `TOOL_CLI_ISOLATION`) and cross-checked: 54 names
in `src`, 54 in this list, no difference. Default column is what the code does when the variable is unset.

| Group | Flag | Gate and reader | Default |
| --- | --- | --- | --- |
| Tool harness | `TOOL_HARNESS_ENABLED` | `platform/config/tool-flags.ts` `=== "1"` | off |
| Tool capability | `TOOL_FILES_ENABLED` | `tool-flags.ts` `=== "1"` | off |
| Tool capability | `TOOL_DATABASE_ENABLED` | `tool-flags.ts` `=== "1"` | off |
| Tool capability | `TOOL_CLI_ENABLED` | `tool-flags.ts` `=== "1"`; CLI also needs `TOOL_CLI_ISOLATION=bwrap` | off |
| Tool isolation mode | `TOOL_CLI_ISOLATION` | `ai/tools/adapters/cli.ts` `=== "bwrap"` (else CLI refuses) | unset (CLI denied) |
| Tool capability | `TOOL_HTTP_ENABLED` | `tool-flags.ts` `=== "1"` | off |
| Tool capability | `TOOL_MEDIA_ENABLED` | `tool-flags.ts` `=== "1"` | off |
| Tool capability | `TOOL_DELEGATION_ENABLED` | `tool-flags.ts` `=== "1"` | off |
| Tool capability | `TOOL_RIMORA_API_ENABLED` | `tool-flags.ts` `=== "1"` | off |
| Tool capability | `TOOL_GITHUB_ENABLED` | `tool-flags.ts` `=== "1"` | off |
| Tool capability | `TOOL_JIRA_ENABLED` | `tool-flags.ts` `=== "1"` | off |
| Tool capability | `TOOL_GOOGLE_DRIVE_ENABLED` | `tool-flags.ts` `=== "1"` | off |
| Sandbox | `SANDBOX_ENABLED` | `sandbox-client.ts`, `sandbox-transport.ts` `=== "true"` | off |
| Sandbox | `SANDBOX_GOVERNANCE_ENABLED` | `sandbox-client.ts` `=== "true"` | off |
| Sandbox exec | `SANDBOX_EXEC_ENABLED` | `sandbox-exec-client.ts`, `sandbox-exec/runs/route.ts` `=== "true"` | off |
| Sandbox exec | `SANDBOX_EXEC_GOVERNANCE_ENABLED` | `sandbox-exec-client.ts`, route `=== "true"` | off |
| MCP | `MCP_OAUTH_ENABLED` | `mcp-oauth.ts` `envIsLiteral(..., "true")` | off |
| Legacy approvals | `LEGACY_REMOTE_APPROVALS_ENABLED` | `approvals/infrastructure/legacy-compat.ts` `"true"` | off |
| CEO console | `CEO_TOOLS_ENABLED` | `direct-run.ts` `ceoToolsEnabled`: **unset = on** (only `0`/`false` disables) | **ON (conflict, §11.5)** |
| Employee | `EMPLOYEE_VIEW_ENABLED` | `employee-view.ts` `=== "1"` | off |
| Employee | `AGENT_SWARM_ADVISORY_DISPATCH_ENABLED` | `agent-swarm.ts` `=== "1"` | off |
| DeepAgent | `DEEPAGENT_CORE_ENABLED` | `deepagent/graph.ts` `=== "true"` | off |
| DeepAgent | `DEEPAGENT_MEETINGS_ENABLED` | `meetings/domain/meeting.ts` (injected) `=== "true"` | off |
| SDLC delegation | `SDLC_DELEGATION_ENABLED` | `gates/flags.ts` `=== "true"` (master) | off |
| SDLC delegation | `SDLC_PROJECT_DELEGATION_ENABLED` | `platform/config/env.ts` reader `=== "true"` | off |
| SDLC gates | `SDLC_PHASE_GATES_ENABLED` | `gates/flags.ts` `=== "true"` | off |
| SDLC gates | `SDLC_RISK_ACCEPTANCE_ENABLED` | `gates/flags.ts` `=== "true"` (needs phase gates) | off |
| SDLC async | `SDLC_ASYNC_TASKS_ENABLED` | `async/flags.ts` `=== "true"` (needs delegation) | off |
| SDLC cost | `SDLC_COST_BUDGETS_ENABLED` | `cost/flags.ts` `=== "true"` (needs model cost) | off |
| SDLC cost | `SDLC_MODEL_COST_ENABLED` | `cost/flags.ts` `=== "true"` | off |
| SDLC dogfood | `SDLC_CR_DOGFOOD_ENABLED` | `cr-graph/flags.ts` `=== "true"` | off |
| SDLC reports | `SDLC_DEEPAGENTS_REPORTS_ENABLED` | `platform/config/env.ts` `=== "true"` | off |
| SDLC reports | `SDLC_DEEPAGENTS_DURABLE_REPORTS_ENABLED` | `platform/config/env.ts` `=== "true"` | off |
| SDLC fan-out | `SDLC_FANOUT_MEETINGS_ENABLED` | `platform/config/delegation-flags.ts` `=== "true"` | off |
| SDLC fan-out | `SDLC_FANOUT_PHASE_ARTIFACTS_ENABLED` | `platform/config/env.ts` `=== "true"` | off |
| SDLC VFS | `SDLC_VFS_ENABLED` | `composite-backend.ts`, `publish-artifact.ts` `=== "true"` (master) | off |
| SDLC VFS | `SDLC_VFS_ARTIFACTS_ENABLED` | `publish-artifact.ts` `=== "true"` | off |
| SDLC VFS | `SDLC_VFS_SCRATCH_ENABLED` | `composite-backend.ts` (mount) | off |
| SDLC VFS | `SDLC_VFS_CONTEXTS_ENABLED` | `composite-backend.ts` (mount) | off |
| SDLC VFS | `SDLC_VFS_MEMORIES_ENABLED` | `composite-backend.ts` (mount) | off |
| SDLC VFS | `SDLC_VFS_SKILLS_ENABLED` | `composite-backend.ts` (mount) | off |
| SDLC VFS | `SDLC_VFS_TOOLSPACE_READ_ENABLED` | `composite-backend.ts` (mount; needs tool capability) | off |
| SDLC VFS | `SDLC_VFS_MODEL_CONTEXT_ENABLED` | `model-context.ts` `=== "true"` | off |
| SDLC skills | `SDLC_SKILLS_DISCLOSURE_ENABLED` | `skills/pointers.ts` `=== "true"`; injected into prompts (§11.3) | off |
| Delegation graph | `UNIFIED_DELEGATION_GRAPH_ENABLED` | `platform/config/env.ts` `=== "true"` | off |
| Delegation notify | `PROJECT_DELEGATION_NOTIFICATIONS_ENABLED` | `platform/config/delegation.ts` `=== "true"` | off |
| Observability | `AI_TRACE_SPANS_ENABLED` | `ai/tracing/with-ai-trace-spans.ts` (unset = no spans) | off |
| Observability | `RIMORA_OTEL_ENABLED` | `platform/config/env.ts` `=== "true"` | off |
| AI | `MODEL_GATEWAY_ENABLED` | `platform/config/env.ts` `=== "true"` | off |
| AI | `CONTEXT_PREP_ENABLED` | `platform/config/ai.ts` `=== "true"` | off |
| Notifications | `EMAIL_ENABLED` | `channels/base.ts` `isChannelEnabled` (`1`/`true`/`yes`) and `EMAIL_FROM` | off |
| Notifications | `DISCORD_ENABLED` | `channels/base.ts` `isChannelEnabled` and `DISCORD_WEBHOOK_URL` | off |
| Notifications | `TELEGRAM_ENABLED` | `channels/base.ts` `isChannelEnabled` and `TELEGRAM_BOT_TOKEN` | off |
| Notifications | `WHATSAPP_ENABLED` | `channels/base.ts` `isChannelEnabled` and `WHATSAPP_TOKEN` | off |

Not capability gates (modes or script-only), recorded so the list is complete: `MCP_LEGACY_COMPAT` (mode, default `stateless`,
`reject` opts out); `AI_TOOL_CALLS_ENABLED` (read only by `scripts/qa-seed-tool-request.mjs`, not by the app).

**Status of N2.3.** Approval is recorded. Code defaults are **unchanged**; enabling a capability means setting the variable on
a named deployment, and that is not done in this session. Before any deployment enables a `TOOL_*`, `SANDBOX_EXEC_*` or CLI flag,
the N2.1 caveat applies: the bubblewrap evidence was produced with a binary built in `/tmp` (static libcap); a deployment must
rebuild or install `bwrap` itself and rerun `tests/integration/features/tooling/cli-isolation-escape.test.mjs` with
`TOOL_CLI_BWRAP_PATH` set.

### 11.2 N5.1 — avatar GLB re-export: source facts, approval, and status

- Approval: user, 2026-12-25 (\"N5.1 re-export is approved. Record the documentation in the CR first\").
- Current payloads: `public/glb/avatar_male.glb` 11,774,812 bytes and `avatar_female.glb` 11,615,328 bytes (about 11.7 MB each).
  `voxel_bot.glb` and `voxel_bot_feminine.glb` are small (about 58 KB and 70 KB).
- Generator: `scripts/generate-employee-avatars.mjs`. It reads `process.argv[2]` (default `/tmp/rb/src`) as a **flat** directory and needs
  `Business_Male_06.fbx` (male body) or `Business_Female_01.fbx` (female body), the matching `m_<name>.tga` / `f_<name>.tga` textures
  (prefix `m025` / `f014`), and the animation clips `m_<clip>.fbx` / `f_<clip>.fbx`. Output goes to `public/glb/avatar_<variant>.glb`.
- `public/glb/LICENSES` is **referenced by the generator's comment but absent from the repository**. It must be created with the
  Rocketbox MIT notice (Copyright (c) 2020 Microsoft) before the re-exported GLBs are committed.
- Raw-asset source: upstream `microsoft/Microsoft-Rocketbox` is **archived** (read-only, default branch `master`, about 4.1 GB of
  repository data). The per-avatar paths guessed in this sandbox (`Assets/Avatars/Adults/Business_Male_06/...`) returned 404,
  so the exact layout has not been verified. The third-party conversion `ch-bas/rocketbox-threejs` (MIT) publishes converted GLBs;
  it is **not** a drop-in source because the generator expects FBX/TGA.
- **Status: blocked on assets.** No `Business_*`, `m_025*` or `f_014*` files exist in the sandbox (`find /` returned none, and
  `/tmp/rb` does not exist). Downloading the archive (about 4 GB) is a separate, approved-scope action that has not been taken in
  this session. A re-export also needs a visual check on a host, which the sandbox cannot do.
- Recommendation (unchanged): re-export with 512 px textures and per-room lazy loading, after the visual check.

### 11.3 Env injection design (N3.4 residual, commit `84947bc`)

- **Rule.** `domain/` and `shared/` never read `process.env` and never import `platform/config`. The application or
  infrastructure caller reads the value (`envValue`, `envSnapshot`) and passes it in. Enforced by `domain-pure`, `shared-pure`,
  and the broad ratchet in `tests/contract/n3-4-env-contracts.test.mjs`, which now has no `domain/` or `shared/` exclusion.
- **Shape.** Pure functions take the value or a snapshot object (`EnvSnapshot`, from `envSnapshot()`). Parameters are
  **required**: no defaults hide a missing caller. The compiler lists every caller.
- **NEXT_PUBLIC_*.** Next.js inlines only literal `process.env.NEXT_PUBLIC_X` reads, so those literals live in the UI
  components that render them and pass the value into the domain parser (`OfficeScene`, `office-walk-planning.ts`,
  `ChatQuickResponseButtons.tsx`).
- **Prompt builders.** `buildSystemPrompt` (chat and employee) takes required `discloseSkills` and `officeAlwaysOn`. Server and
  infrastructure callers compute them from the snapshot.
- **Proof.** `tests/unit/domain/env-injection.test.mjs` (4) sets an ambient value that must be ignored.
- **Not done.** Startup validation and a typed env schema are not added; they change boot behaviour and need a separate decision.

### 11.4 `console.*` postponement (user decision)

- The 14 remaining strict `console.*` call sites in 12 files are **postponed by user decision** (2026-12-25). They sit in
  excluded layers (`.tsx`/UI, `application/`, `domain/`). They are not moved now. Ratchet: `tests/contract/n3-3-logging-contracts.test.mjs`.

### 11.5 `CEO_TOOLS_ENABLED` defaults on — **owner decision: keep on by default (2026-12-25)**

- The CR says conditional capabilities stay default-off. `CEO_TOOLS_ENABLED` is read by `ceoToolsEnabled()`, which
  returns true when the variable is unset, and `.env.example` documents this as deliberate. This is a pre-existing owner
  choice, so I did **not** change it.
- **Decision (user, 2026-12-25): keep "on by default".** Recorded as a deliberate, named **exception** to the default-off rule
  for the CEO tools console only. Code unchanged. Setting `CEO_TOOLS_ENABLED=0` or `false` still disables it. No other
  capability inherits this exception.

- **N4.1 (slice 2) — impl `449c501`** — `features/tooling/application/direct-run-gate.ts` (pure `directRunRefusal`): the
  refusal order (principal → CEO console switch → harness → registration → allowlist) is decided from supplied facts. Infrastructure
  maps each reason to the unchanged refusal wording (`refusedFor`; every message string verified present in the committed file).
  `ceoToolAllowlist` is read only for a registered tool, as before. Tests: `tests/unit/features/tooling/direct-run-gate.test.mjs` (3).
  **Still open:** the submit, result-serialisation, and model-answer steps of `runDirectTool`, and the approval and execution use cases.
  - Gates (with `TOOL_CLI_BWRAP_PATH` set): typecheck 0 · lint 0 · lint:arch 0/0 (1305 modules, 6369 deps) · test 398 pass / 0 fail / 0 skipped · build 0.

### 11.6 Decisions received 2026-12-25 (round 2)

| # | Decision (user) | Recorded consequence |
| --- | --- | --- |
| 1 | `CEO_TOOLS_ENABLED` stays on by default | Named exception to default-off (§11.5). No code change. |
| 2 | Use the two attached avatar-related files; do **not** use `microsoft/Microsoft-Rocketbox` | Attached `generate-voxel-bot.mjs` is self-contained (procedural, three.js only); it is byte-identical to `scripts/generate-voxel-bot.mjs`. Attached `generate-employee-avatars.mjs` is byte-identical (ignoring CR line endings) to the repo copy, and its **only inputs are the Rocketbox FBX/TGA files** (`ASSET_DIR`, `Business_Male_06`, `Business_Female_01`, `m_*`/`f_*` clips). Using it without Rocketbox is impossible, so the avatar GLB re-export remains **blocked; conflict raised to the user (§11.2)**. |
| 3 | N4.1 approved; keep inline with the backlog (`docs/reviews/2026-12-25-next-implementation-backlog.md`, N4.1: vertical slices per use case, infrastructure keeps adapters/store, existing bound/unbound port tests green, unbound contexts fail closed) | N4.1 proceeds as use-case slices (§11.8). |
| 4 | "Too many parameters on the .env, find a way to solve N3.4" | Decision: **the typed environment schema is the single source of truth** (§11.7). The variable count is not reduced, because removing a knob changes behaviour. Sprawl is addressed by typing, grouping, validating and checking documentation against the schema. |
| 5 | Skip N0; any production-related issue needs a new review session | N0 stays excluded (§4.1). No production-readiness claim. A new review session is required for any production matter. |

### 11.7 N3.4 — typed environment schema (decision 4) — landed in `2fda382`

- The schema lives in `platform/config/env-schema.ts`: every registered name (162) has a group, a kind, and the accepted
  literal set for flags. It is the single source. `REGISTERED_ENV_NAMES` is derived from it.
- Validation (`validateEnv`) is **warn-only** at startup (instrumentation). It never stops boot, so deployments behave as before.
  It reports: a flag set to a literal that its reader does **not** accept (for example `TOOL_CLI_ENABLED=true` has no effect because
  the reader needs `1`), an integer that does not parse, a URL that is not absolute, and any `TOOL_`/`SANDBOX`/`SDLC_`/`MCP_`/`CEO_`
  style name that is not in the schema (typo guard).
- `.env.example` must document every schema name (contract test). The grouped schema is the reviewable index of the parameters.
- Not in scope and recorded as residual: whole-object seams (`env = process.env` parameters), `NEXT_PUBLIC_*` literal reads (Next
  inlines only literal reads), and `instrumentation.ts`.

### 11.8 N4.1 — use-case slices (decision 3)

Per the backlog: one vertical slice per use case; infrastructure keeps adapters and stores; port tests stay green; unbound
contexts fail closed. Slice plan and status are recorded in §4.1 as each lands.

### 11.9 N5.1 — blocked on a decision

Avatar re-export needs raw source assets. The attached generator requires Rocketbox assets, which decision 2 excludes. The
voxel bots are self-contained. **Reproducibility check run (2026-12-25):** the attached `generate-voxel-bot.mjs`, run
in this sandbox, reproduces both committed files byte-for-byte (`voxel_bot.glb` 57,628 bytes, sha256 `289f5c93…`;
`voxel_bot_feminine.glb` sha256 `19c1bc16…`). No repository file changed. Options for the avatar source are for the user:
(a) a non-Rocketbox FBX/TGA source, with the generator's inputs mapped to it and its licence recorded; or (b) keep the current
11.7 MB GLBs and accept N5.1 as deferred.

### 11.10 Slice records (round 2)

- **N3.4 (typed schema + validation) — impl `2fda382`.** `platform/config/env-schema.ts` holds 221 variables with group and
  kind; it is the source of `REGISTERED_ENV_NAMES`. The schema is derived from every literal read in `src`, `scripts`,
  `next.config.ts` and `compose.yaml`, not only from the old 162-name registry. Each `flag-*` kind follows the exact reader:
  `flag-one` = `"1"` (14 flags, incl. `TOOL_*_ENABLED`); `flag-true` = `"true"` (37 flags, incl. `SDLC_VFS_*`, `SIDECAR_ENABLED`);
  `flag-channel` = `1/true/yes` (4 channels + `EMAIL_SMTP_SECURE`); `flag-ceo` = on unless `0`/`false` (§11.5).
  `platform/config/env-validate.ts` (pure, warn-only): `no-effect` (a truthy-looking value the flag ignores, e.g. `TOOL_CLI_ENABLED=true`),
  `not-integer`, `not-url`, `not-uri`, `not-in-enum`, and `unknown-name` for owned prefixes with a nearest-name hint. Secret values
  are never echoed. `instrumentation.ts` logs findings through the structured logger on Node start and never stops boot.
  `.env.example`: 22 variables the schema found undocumented were added; the reverse check (every documented name is in the schema) passes.
  Test: `tests/unit/platform/config/env-schema.test.mjs` (7).
  **Not done, stated plainly:** the variable count is not reduced (removing knobs changes behaviour); whole-object seams
  (`env = process.env` parameters), `NEXT_PUBLIC_*` literal reads and `instrumentation.ts` still read directly. The backlog's
  acceptance gate ("`process.env` only inside owned leaves") is therefore **not** fully met; the residual is listed here.
  - Gates: typecheck 0 · lint 0 · lint:arch 0/0 (1307 modules, 6373 deps) · test 405 pass / 0 fail / 0 skipped · build 0.
- **N4.1 (slice 3) — impl `72161a5`** — `features/tooling/application/submission-plan.ts`: `initialRequestStatus` and
  `replayVerdict` (the idempotent replay decision; infrastructure maps verdicts to the unchanged public results).
  `features/tooling/application/approval-rules.ts`: `approvalTiming` (expired before the lifetime cap, as before),
  `isSelfApprovalRefused` (owner-operator may approve its own bot), `argumentsHashMatches`. The approval flow's ordered reads and
  writes deliberately stay in `orchestrator-approvals.ts`: moving them would reorder side effects. Tests:
  `tests/unit/features/tooling/submission-plan.test.mjs` (4), `approval-rules.test.mjs` (4).
  - Gates: typecheck 0 · lint 0 · lint:arch 0/0 (1309 modules, 6375 deps) · test 413 pass / 0 fail / 0 skipped · build 0.
- **N4.1 (slice 4) — impl `788833c`** — `features/tooling/application/execution-rules.ts`: `resultRejection` (a value
  with no JSON form, or over the tool's byte limit, is a `validation` failure with the unchanged wording and a bounded detail)
  and `terminalOutcome` (success; a `denied` failure answers 403; any other failure answers 400). Infrastructure
  (`orchestrator-execution.ts`) keeps `JSON.stringify` inside its error boundary, so a cyclic value still becomes `internal`,
  and keeps the tool call, the timeout, and every persisted transition. Tests: `tests/unit/features/tooling/execution-rules.test.mjs` (4).
  **Still open in N4.1:** the persisted transitions and the DB-ordered approval flow, the outcome DTO mapping (`toToolExecutionOutcome`),
  and the `runTool` timeout/abort wrapper (kept in infrastructure by design: it owns timers and the tool call).
  - Gates: typecheck 0 · lint 0 · lint:arch 0/0 (1310 modules, 6376 deps) · test 417 pass / 0 fail / 0 skipped · build 0.

### 11.11 N5.1 — decision repeated (2026-12-25, round 3): conflict unchanged

- User restated: use the two attached avatar files; do not use `microsoft/Microsoft-Rocketbox`.
- Re-checked the attached `generate-employee-avatars.mjs`: no fallback or procedural path exists. Its inputs are only
  `Business_Male_06.fbx` / `Business_Female_01.fbx`, the `m025_*` / `f014_*` TGA textures, and the `m_*` / `f_*` clip FBX files
  (`ASSET_DIR`, default `/tmp/rb/src`). Without those files it cannot run, and those file names come from Rocketbox.
- Attached `generate-voxel-bot.mjs` is self-contained; its output is already reproduced byte-for-byte (§11.9).
- **Status:** avatar re-export stays blocked. No code or GLB changed. Asked the user to choose a licensed source
  with the same asset layout, or to defer N5.1.

### 11.12 N5.1 — user decision (round 3): lazy-load, no new assets

- The user chose **lazy-load instead of re-export** (no asset change). This is a different N5.1 item from the re-export and
  is recorded as approved by the user on this date.
- Scope: the employee avatar GLBs (`avatar_male.glb`, `avatar_female.glb`) load only when a workstation view needs them.
  Files, names, routes and public contracts are unchanged. The Rocketbox source is not used.

### 11.13 N5.1 lazy-load — implementation record (2026-12-25)

- Commit `29566e3` (`perf(employee): lazy-load avatar GLBs after idle`). Changed `employee-avatar-glb.ts`: `attachPhotorealAvatars` now takes an injected scheduler (default: `requestIdleCallback` with a 1500 ms bound, or a 300 ms timeout fallback). The GLB start is deferred until idle, and `dispose()` cancels a pending start. Without a `window` (tests, prerender) it runs at once, so server behaviour is unchanged.
- The pool already caches each URL once (`bot-glb-pool.ts`, `templates` map), so shared files still download once.
- URLs, routes, and public contracts are unchanged. Asset files are unchanged. The Rocketbox source was not used.
- Test: `tests/unit/features/employee/avatar-lazy-load.test.mjs` (3/3): no request before the scheduler runs; both avatar URLs requested after it runs; dispose before the start cancels it and makes no request.
- Gates: typecheck 0; lint 0; lint:arch 0 warnings/0 errors (1310 modules, 6376 deps); test 420/0/0 (was 417); build 0. Docker/N0 excluded, so no host evidence exists.
- Not measured: the browser-level network timing effect. Only the unit-level scheduling behaviour is verified here.

### 11.14 N4.1 slice 5 — approval decision sequence (owner approval, 2026-12-25)

- **Approval.** The user replied "Approved, continue" to the design sign-off request in §10/§11.10. This slice moves the ordered human decision flow from `infrastructure/orchestrator-approvals.ts` into the application layer, as the backlog asks (vertical slice per use case, infrastructure keeps adapters).
- **Design.** `src/features/tooling/application/approval-decision.ts` exports `decideToolApproval(port, command, deps)`. It is pure: no database, framework, or `ai/` import. It runs the same sequence as before: load, approver, requester active, timing (expired, then TTL), arguments hash, token reuse, then reject, or revalidate, approve, start, and execute. Every read and write goes through `ApprovalDecisionPort`. Time and the TTL cap are injected.
- **Adapter.** `orchestrator-approvals.ts` implements the port with the existing persistence, registry, and policy calls. It maps each verdict to the existing messages and status codes (`approvalVerdictResult`). `markPendingDenied` and `approvalTransitionFailure` moved into that file. Their only caller was the approval flow.
- **Deliberate behaviour change (disclosed).** In the old code, the tool-revalidation denial ran inside a `try`. If its write threw, the `catch` could issue a second denial. In the new code, the checks and the write are separate, so a throwing write is not retried. Messages and status codes are unchanged. No test exercised the throwing path.
- **Still in infrastructure by design:** the `withApprovalDecisionLock` process-local serialization, `validateToolApprovalInput`, the ingress and trust checks, and `toolHarnessEnabled`.
- **Tests:** `tests/unit/features/tooling/approval-decision.test.mjs` (14/14). Covers exact call order for approve, reject, expired, TTL, hash mismatch, token reuse, retired requester, revalidation denial, denial race (conflict status), commit failure (status read), not-awaiting, not-found, approver refusal, self-approval (owner allowed, non-owner refused), and start failure.
- **Gates at `6898b2b`:** typecheck 0; lint 0; lint:arch 0 warnings/0 errors (1311 modules, 6377 deps); test 434/0/0 (up from 420); build 0. Docker/N0 excluded, so no host evidence exists.
- **Not verified:** the database-level behaviour of the adapter (compare-and-set and token rows) is covered only by existing integration paths, not by a new test. This is a disclosed gap.

### 11.15 N4.1 slice 6 — outcome DTO projection (2026-12-25)

- Commit `aecaba2`. `application/outcome-view.ts` exports `toToolOutcomeView`, a generic pure projection from a stored row to the outcome DTO. `ToolExecutionOutcomeDTO` is now an alias of the generic view in `persistence/tool-requests.ts`. `toToolExecutionOutcome` delegates to it.
- Behaviour is unchanged: `resultJson` is included when not null; `errorCategory` when truthy; timestamps as ISO strings.
- Test: `tests/unit/features/tooling/outcome-view.test.mjs` (3/3).
- Gates: typecheck 0; lint 0; lint:arch 0 warnings/0 errors (1312 modules, 6378 deps); test 437/0/0; build 0. Docker/N0 excluded.
- Not moved (need a decision, §11.10): the `runTool` timeout/abort wrapper and the `direct-run.ts` engine.

### 11.16 N4.1 slice 7 — execution deadline and abort (2026-12-25)

- Commit `c3e96ff`. `application/execution-deadline.ts` exports `runWithDeadline(start, {timeoutMs, timers, onTimeout})`. It aborts the signal at the deadline and rejects with the error from `onTimeout`. The timer is cleared once the execution settles. Timers are injected. The module imports no domain error or ambient global.
- `runTool` keeps the registry lookup, authorization re-check, serialization, and result-size rejection in infrastructure, and calls `runWithDeadline` with real timers and the `ToolExecutionError("timeout")` factory. The timeout message and the abort behaviour are unchanged.
- Test: `tests/unit/features/tooling/execution-deadline.test.mjs` (5/5), using fake timers: settles in time; deadline aborts and rejects; execution rejection and synchronous throw both clear the timer; no abort on success.
- Gates: typecheck 0; lint 0; lint:arch 0 warnings/0 errors (1313 modules, 6379 deps); test 442/0/0; build 0. Docker/N0 excluded.
- Still in infrastructure (§11.10): the `direct-run.ts` engine. It is a larger slice that needs a separate design decision.

### 11.17 N4.1 slice 8 — direct-run engine: approval and design (2026-12-25)

- **Approval.** The user replied "Approved, continue" after the plan in §11.16 and the previous turn. The approved plan: move the `direct-run.ts` use case (`runDirectTool`) into the application layer behind one port. The port covers every external call (principal and tool lookup, submit, and narration). The existing side-effect order is kept, and each branch gets a test.
- **Design.**
  - `application/direct-run-engine.ts` exports `runDirectToolEngine(port, input, deps)`. It runs the gate (`directRunRefusal`, unchanged), the principal check, the submit, the submit-failure status mapping, the result shaping, and the narration notices. It has no database, framework, provider, or other-feature import.
  - Port: `registeredTool`, `submit`, and `narrate`. The adapter in `infrastructure/direct-run.ts` keeps the read model load, prompt building, provider call, and env reads. `deps` injects `consoleEnabled`, `harnessEnabled`, `allowlist`, and `newId`.
  - Exports used by `src/app/api/tools/route.ts` (`runDirectTool`, `directToolsFor`) and the env functions stay in `infrastructure/direct-run.ts`.
- **Unchanged:** the user-facing messages, the refusal order, the `CEO_TOOLS_ENABLED` default-on exception (§11.5), the idempotency namespace, and the bounds (6000 / 1000 / 1200 characters).
- **Status before implementation:** not started. Gates and results go in the slice record below.

### 11.17a N4.1 slice 8 — record (2026-12-25)

- Commit `4ad5b49`. Implementation of the approved plan in §11.17. `application/direct-run-engine.ts` holds the gate call, principal check, submit, submit-failure status mapping (`403` refused, `400` invalid, other failed), result shaping, and the narration notices. `infrastructure/direct-run.ts` is the adapter: it keeps the read-model load, the system prompt, the provider call, the env reads, and `directToolsFor`. Exports used by `/api/tools` are unchanged.
- Behaviour is unchanged, with one structural note: the report is now built in the engine, not the adapter. It is pure, so no effect order changes. The narration step is one port call; the adapter still builds the prompt before the provider call and still lets prompt-building errors propagate, as before.
- Tests: `tests/unit/features/tooling/direct-run-engine.test.mjs` (12/12): principal refusal, console-disabled wording, unregistered tool (allowlist not read), allowlist by name or capability, idempotency key shape, status mapping, 403 notice without narration, model answer, no-model / no-key / failed notices, report contents, bounded turn and local answer, refusal and failure wording.
- Gates: typecheck 0; lint 0; lint:arch 0 warnings/0 errors (1314 modules, 6380 deps); test 454/0/0; build 0. Docker/N0 excluded.
- Not verified: a live provider call and a live submit against the database. The adapter wiring is type-checked and build-checked but not exercised end-to-end here.

### 11.18 N3.4 residual slice 9 — server-side URL fallbacks (2026-12-25)

- Commit `0461727`. Four server-side reads of `process.env.NEXT_PUBLIC_APP_URL` / `NEXT_PUBLIC_BASE_URL` now go through `envValue(...)`: `approvals/infrastructure/token.ts`, `tooling/infrastructure/mcp-auth.ts`, `tooling/infrastructure/mcp-http.ts`, `notifications/infrastructure/channels/base.ts`. The values are identical (`envValue(n) = process.env[n]`). The four files join the `MIGRATED` ratchet in `tests/contract/n3-4-env-contracts.test.mjs`.
- **Not moved, by necessity:** the literal `process.env.NEXT_PUBLIC_*` reads in client components (`ChatQuickResponseButtons.tsx`, `use-tools-launcher.ts`, `OfficeScene.tsx`, `office-walk-planning.ts`). Next.js inlines `NEXT_PUBLIC_*` only for literal `process.env.NAME` expressions, so these cannot go through a helper without breaking the client bundle. Also not moved: the `env = process.env` default-parameter seams (already injectable), `instrumentation.ts` (`NEXT_RUNTIME` and whole-object validation), and the `workers/` processes, which load their own environment.
- Tests: contract ratchet 14/14 (the four files are now checked).
- Gates: typecheck 0; lint 0; lint:arch 0 warnings/0 errors (1314 modules, 6380 deps); test 458/0/0; build 0. Docker/N0 excluded.
- The N3.4 gate "`process.env` only inside owned leaves" is still not met: the remaining raw reads above are the reasons listed, so the gate needs an explicit owner decision to close (for example, accepting the client-literal exception in writing).

### 11.19 Decisions after slice 9: N3.4 gate boundary and N2.3 enablement (2026-12-25)

- **N3.4 gate boundary: approved as an exception.** The user replied "Approved, continue" to the proposal in §11.18. Reading recorded here: the user approved accepting the following as the N3.4 boundary. Client-component `process.env.NEXT_PUBLIC_*` literals stay literal, because Next.js inlines only literal expressions. Default-parameter seams (`env = process.env`) are injection points. `instrumentation.ts` and `workers/` keep their own environment reads. The gate "`process.env` only inside owned leaves" is therefore met with this exception. Scope is limited to these categories. Any other raw read outside `platform/config` still fails the gate.
- **N2.3 enablement: an environment action, not a code change.** The approved meaning is that the 54 enablement flags (§11.1) are set per deployment. Code defaults stay off, as the CR requires for conditional capabilities. The only default-on flag is `CEO_TOOLS_ENABLED` (§11.5). Checked on this branch: every flag named in §11.1 appears in `.env.example` and in `src/`. The harness switch `TOOL_HARNESS_ENABLED` and the capability switches are exact-match `"1"` checks (default off). `SDLC_DELEGATION_ENABLED` is an exact-match `"true"` check (default off). No deployment was performed here. Host verification is N0, which is skipped.
- **No code change in this record.** Gates are unchanged from slice 9 (`0461727`): typecheck 0; lint 0; lint:arch 0 warnings/0 errors (1314 modules, 6380 deps); test 458/0/0; build 0. Docker/N0 excluded.

### 11.20 Queue closure (2026-12-25)

- The user replied "I Confirm Closure". The owner accepted, for N3, N4 and N5: the postponed 14 `console.*` calls (§11.4), the N4 infrastructure residuals kept by design (§11.10, §11.14–§11.17a), the N3.4 gate exception (§11.19), and the N5.1 lazy-load in place of re-export (§11.12–§11.13).
- Checklist: N3, N4 and N5 are ticked with this closure note. N1 and N2 were already ticked. **N0 remains unchecked and skipped** (§5.1, §11.1 disclosure). It is not evidence of a passed host gate.
- No production-readiness claim is made. Host evidence (N0) is absent. The N2.1 bubblewrap build is not reproducible from the workspace, so deployment must rebuild `bwrap` and rerun the escape suite. The database-level and live-provider paths of the approval and direct-run adapters have no test here (§11.14, §11.17a).
- Any production-related issue needs a new review session, per the owner's instruction.

### 11.21 DB-level and live-provider evidence for the approval and direct-run adapters (2026-12-25)

- **Request.** The user asked: "Ok, continue with the remain approval adapter and the direct-run adapter. Add database-level and live-provider test for §11.14, §11.17." This closes the two gaps recorded in §11.14 and §11.17a.
- **Commit `b32a46c`.** Three integration files, all against a scratch SQLite database migrated with the app's own migrations:
  - `tests/integration/features/tooling/approval-adapter.test.mjs` (10/10). Runs the real `submitApprovalDecision`. Covers: the approved path end to end (the file is created in the toolspace and the row reaches `succeeded`); rejection (no file, no run); a mismatched arguments hash (denied in the database, no approval row); a reused token (409, no state change); an expired approval (410, row `expired`); a lifetime over 24 hours (400); a non-operator claim (403, no write); a retired requesting bot (denied in the database); a policy change between request and approval (denied with the policy reason, no file); unknown and resolved requests (404 and 409).
  - `tests/integration/features/tooling/direct-run-adapter.test.mjs` (9/9). Runs the real `runDirectTool`. Covers: a non-owner refusal with no row; the owner's read-only run (a `system` request row, the idempotency namespace, the no-key notice); a mutation run directly with no approval row; invalid arguments; an unregistered tool; `CEO_TOOLS_ENABLED=0`; the allowlist; the harness switch; the no-model notice. Refusals are checked for "no request row written".
  - `tests/integration/features/tooling/direct-run-live-provider.test.mjs` (1, **skipped**). It calls a real model provider and runs only when `RIMORA_LIVE_PROVIDER_TEST=1` and `OPENAI_API_KEY` are set. **It was not run.** This sandbox has no egress to model providers and no key. A skip is not a pass.
- **Defect found and fixed (behaviour change, disclosed).** An invalid submission was narrated as "`files.list` ran directly — no approval was requested", although it never ran. The original code had the same flaw, and the refactor in slice 8 kept it. `localToolAnswer` now treats `invalid` like `refused`: "`<tool>` did not run: `<reason>`". The unit test `direct-run-engine.test.mjs` pins the wording. No route or JSON field changed; only the human answer text.
- **Environment note.** The sandbox was reset during this turn. The local branch had been reset to the base commit with the working tree missing files, so I backed up the tree to `/tmp/rimora-worktree-backup-1798199252.tgz` and reset the branch to the pushed head `a791b23`. No unique work was lost (the tree held no content absent from the remote).
- **bubblewrap rebuilt.** The earlier `/tmp/bwrap-build` binary was gone, so the N2.1 escape suite skipped 7 tests. I rebuilt bubblewrap 0.13.1 in `/tmp/bwrap-build` with a static libcap built from the Distrotech `master` branch (the earlier build used a different libcap source) and a local `pkg-config` shim that answers only for `libcap`. The escape suite now runs 8/8 with 0 skipped. The caveat in §11 still applies: the build is not reproducible from the workspace, and deployment must rebuild `bwrap` and rerun the suite.
- **Gates at `b32a46c`:** typecheck 0; lint 0; lint:arch 0 warnings/0 errors (1314 modules, 6380 deps); test 478 pass / 0 fail / **1 skipped** (live provider, stated above); build 0. Docker/N0 excluded.
- **Still not evidenced:** a live provider narration (the skipped test above). Production database behaviour beyond the scratch SQLite file. N0 remains skipped.

