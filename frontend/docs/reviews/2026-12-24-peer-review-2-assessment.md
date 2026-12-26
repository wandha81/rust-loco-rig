# Peer review 2 — security and reliability assessment

## Scope and disposition

- The user supplied this peer review on 2026-12-24. It reports a read-only review at source commit `a013b0efae0806f0b3b2e6f4506440ee19d64344`; it names `arena/eb6648f0-rimora`, while this workspace remains on `arena/ad6042a8-rimora`. No branch switch was performed; the cited source commit matches the base of the current branch.
- This assessment cross-checks the peer’s concrete findings against the current checkout. No application build, browser suite, Python suite, dependency installation or exploit reproduction was run; targeted dependency-free Node checks were used for source facts and documentation validation. The topic numbers below are assessment labels, not an assertion that the peer used the same numbering.
- **GitHub Actions is intentionally disabled** because the account is limited from running Actions. Local vanilla JavaScript/Node scripts are accepted evidence; no GitHub workflow is recommended.
- **No further external RASQ integration is in scope.** The future direction is **RASQ as an Agentic Test Management feature in RIMORA**. The peer’s RASQ observations are retained as historical evidence and native-feature lessons, not active release blockers or a request to extend the external adapter.
- The [original local review](2026-12-24-static-review.md) and [peer review 1 assessment](2026-12-24-peer-review-1-assessment.md) remain separate. The [final review](2026-12-24-final-review.md) reconciles them against the target architecture and clean-code rules. No application fix is included in this documentation change.

## Priority summary

| Priority | Peer item | Disposition |
| --- | --- | --- |
| **P1, conditional** | 1 — `cli.run` lacks confinement inside spawned programs | **Confirmed statically.** Default allowlist is blank; if a powerful interpreter is enabled, lexical argv checks are not a filesystem boundary. The broken direct console URL is a separate reachability caveat, not a mitigation for the global orchestrator path. |
| **P1, conditional** | 4 — `sandbox.v2` lacks per-run privilege/filesystem isolation | **Confirmed as a design gap for enabling the real toolchain.** Both flags default off; the stock image only has inert `selftest`. No host escape was demonstrated. |
| **P1, conditional** | 3 — legacy remote execution reports failure as applied/success | **Confirmed statically.** Feature is default-off; when enabled, failed jobs can be returned as `kind: "applied"` and HTTP 200/`ok: true`. |
| **P2** | 5 — outbound response limits are applied after buffering | **Confirmed for representative adapters.** Stream cumulative bytes and keep deadlines active to EOF; not every media path is affected. |
| **P2** | 7 — phase/status write atomicity and races | **Confirmed as integrity leads, not reproduced races.** Ungated phase reads precede the transaction; remote status request and activity are separate writes. A staff-action test explicitly pins partial-state behavior on that separate path. |
| **P2** | 6 — employee presence request body limit | **Confirmed; overlaps original R-06.** Header-only limit plus `req.json()` is bypassable; the existing streamed reader should be used. |
| **P2, conditional** | Narrative — sandbox route wraps failed worker runs as `ok: true` | **Confirmed statically.** The route returns HTTP 200 for valid failed/timed-out worker results; clarify transport success versus execution success. |
| **P3/policy** | 8 — forced-password API inconsistency | **Confirmed; narrow impact.** Chat GET and presence methods omit `mustChangePassword`; chat POST and workstation pages enforce it. Data remains employee-scoped. |
| **Historical only** | 2 — incomplete RASQ evidence and unknown statuses can pass | **Confirmed, with additional details.** Invalid entries are dropped and unknown statuses map to `passed`; retain as native-feature lessons only. |
| **Resolved/operational** | Employee prompt audience, replay caches, version/docs notes | Prompt rank filtering is present. Replay caches are process-local but not promoted to vulnerabilities. Next/eslint version mismatch and stale sandbox README are maintenance notes. |

## Detailed reconciliation

### 1 — P1 conditional: `cli.run` does not confine spawned programs

- [src/ai/tools/adapters/cli.ts:65–80](../../src/ai/tools/adapters/cli.ts#L65-L80) checks lexical argument paths; [129–169](../../src/ai/tools/adapters/cli.ts#L129-L169) checks the command allowlist, then spawns the command directly with `shell: false`. The cwd is realpath-checked, but operand symlinks and interpreter behavior are not confined by those checks.
- [tests/integration/tooling-cli.test.mjs:31–45](../../tests/integration/tooling-cli.test.mjs#L31-L45) explicitly exercises `node -e`; [tests/integration/tooling-orchestrator.test.mjs:36–54](../../tests/integration/tooling-orchestrator.test.mjs#L36-L54) submits `cli.run` through the normal orchestrator path. The tool is [globally registered](../../src/ai/tools/registry.ts#L14-L20) and [requires approval for a write](../../src/ai/tools/adapters/cli.ts#L116-L125).
- **Exposure:** `TOOL_HARNESS_ENABLED=1`, `TOOL_CLI_ENABLED=1`, a nonblank `TOOL_CLI_ALLOWLIST` containing a powerful command/interpreter, and a caller able to submit an approved/granted request. The [policy flags](../../src/ai/tools/policy.ts#L17-L21) and [harness gate](../../src/ai/tools/policy.ts#L39-L55), plus the [blank-allowlist test](../../tests/integration/tooling-cli.test.mjs#L48-L60), confirm that defaults deny execution. The [owner-CEO direct console](../../src/lib/tooling/orchestrator.ts#L70-L79) explicitly bypasses the approval queue for a trusted direct request.
- **Reachability caveat:** Peer review 1’s F1 is independently present: [ToolsLauncher](../../src/components/office/ToolsLauncher.tsx#L90-L107) posts to absent `/api/tools/run`; the real handler is [POST `/api/tools`](../../src/app/api/tools/route.ts#L36-L65). That is not proof the global orchestrator path is unreachable; it only prevents claiming a working direct-console exploit.
- **Suggestion:** Use command-specific fixed-argument schemas, prohibit eval/interpreter options where not needed, validate operand symlinks, and add OS-level confinement. Do not treat approval or lexical argv checks as filesystem isolation. **Confidence: High** for the source weakness; no exploit was run.

### 2 — Historical only: RASQ evidence can overstate completeness

- [src/lib/verification/rasq-client.ts:150–160](../../src/lib/verification/rasq-client.ts#L150-L160) silently drops invalid run entries; [165–180](../../src/lib/verification/rasq-client.ts#L165-L180) maps unknown statuses to `passed`; [187–198](../../src/lib/verification/rasq-client.ts#L187-L198) can turn an unknown status with no counts into a passing observation. [240–259](../../src/lib/verification/rasq-client.ts#L240-L259) ignores failed workflow fetches and derives truncation only from successful batches.
- [src/lib/verification/ingest.ts:109–120](../../src/lib/verification/ingest.ts#L109-L120) computes a verdict from that snapshot; [src/lib/verification/verdict.ts:85–116](../../src/lib/verification/verdict.ts#L85-L116) can return `verified` when remaining executed runs pass and truncation is false, provided a recognized real executor (`playwright` or `desktop_robotjs`) is present and freshness does not override the result. Dry/mock runs are excluded. This expands original H-01/H-02; it is not a new external integration recommendation.
- **Native-feature lesson:** Preserve completeness and provenance explicitly; reject or quarantine malformed evidence, never map unknown status to success, and distinguish empty/incomplete evidence from a passing run. **Confidence: High** for the mapping; no live RASQ call was made.

### 3 — P1 conditional: legacy remote execution reports failed jobs as applied/success

- [src/features/approvals/application/execute.ts:92–100](../../src/features/approvals/application/execute.ts#L92-L100) marks a failed job but returns `kind: "applied"`. [src/app/api/notify/email/route.ts:120–145](../../src/app/api/notify/email/route.ts#L120-L145) then returns HTTP 200 with `ok: true`; the nested `status` may be `failed`.
- [src/features/approvals/infrastructure/legacy-compat.ts:5–8](../../src/features/approvals/infrastructure/legacy-compat.ts#L5-L8) requires exact `LEGACY_REMOTE_APPROVALS_ENABLED="true"`; it is default-off. The email POST also has [CSRF and staff-session checks](../../src/app/api/notify/email/route.ts#L84-L95).
- **Suggestion:** Distinguish “request handled” from “execution succeeded” in the application outcome and HTTP envelope. Add a local test that forces execution failure and asserts that consumers cannot mistake it for success. **Confidence: High** for source semantics; no runtime failure was exercised.

### 4 — P1 conditional: `sandbox.v2` lacks per-run privilege/filesystem isolation

- [sandbox-worker/exec_runner.py:228–249](../../sandbox-worker/exec_runner.py#L228-L249) checks only the final cwd/operand symlink state; an intermediate symlink can be followed. [exec_server.py:46–59](../../sandbox-worker/exec_server.py#L46-L59) creates a shared `/tmp/sandbox-exec-jobs` parent (default concurrency is one); [Dockerfile:15–21](../../sandbox-worker/Dockerfile#L15-L21) runs as UID `65532`. The spawn uses a process group, not a separate UID or OS namespace. [exec_runner.py:438–467](../../sandbox-worker/exec_runner.py#L438-L467) runs tools sequentially in one worktree; later tools can inherit state created by earlier tools.
- Existing [symlink tests](../../sandbox-worker/tests/test_exec_runner.py#L154-L168) cover a symlink left at patch time; they do not demonstrate intermediate-link or sequential-tool safety. The post-run scan can reject a patch, but that does not undo reads or side effects that already occurred inside the worker.
- **Exposure:** Both `SANDBOX_EXEC_ENABLED` and `SANDBOX_EXEC_GOVERNANCE_ENABLED` must be exactly `"true"`; [the client](../../src/lib/sdlc-harness/sandbox-exec-client.ts#L98-L147) also requires a real staff session, active allowlisted project, non-retired member and allowlisted compiled tool. The [identity guard](../../src/features/identity/infrastructure/session.ts#L71-L98) currently restricts real staff sessions to an active operator linked to a non-retired owner-CEO; [default password policy](../../src/features/identity/infrastructure/session.ts#L112-L137) also blocks a forced-password account. The submitted agent ID must belong to the project; it is not required to equal the caller’s linked bot. The [stock image](../../sandbox-worker/Dockerfile#L9-L21) has only inert `selftest`; the [real toolchain stage](../../sandbox-worker/Dockerfile#L36-L67) has a pending digest. The [manifest’s `test` tool](../../sandbox-worker/toolchain.py#L61-L67) can execute candidate test files once that toolchain is supplied.
- **Suggestion:** Do not enable the real toolchain until per-run filesystem, UID and network boundaries are explicit; add intermediate-symlink/race and sequential-tool tests. The [Compose service](../../compose.yaml#L147-L175) already has useful container-level controls, but they are not per-run isolation. **Confidence: High** for the design gap; no host escape or dynamic reproduction was established.

### 5 — P2: outbound response limits are applied after buffering

- [src/ai/model/provider-transport.ts:78–85](../../src/ai/model/provider-transport.ts#L78-L85) reads the complete text before slicing diagnostics; [src/ai/tools/adapters/http.ts:42–48](../../src/ai/tools/adapters/http.ts#L42-L48), [GitHub](../../src/ai/tools/adapters/github/support.ts#L161-L164), [Jira](../../src/ai/tools/adapters/jira/support.ts#L192-L195) and [Drive](../../src/ai/tools/adapters/google-drive/transport.ts#L83-L85) do the same for representative outbound clients.
- [withEgressGuard](../../src/lib/tooling/http-egress.ts#L289-L304) keeps the deadline through consumption, but it does not supply a byte cap. The legacy RASQ helper also [clears its timer before reading the body and calls `response.json()` without a cap](../../src/lib/verification/rasq-client.ts#L99-L109); that is a historical/native-feature lesson, not active external integration work.
- The peer’s broad media claim needs narrowing: [media-transport.ts:47–64](../../src/ai/tools/adapters/media-transport.ts#L47-L64) already streams image downloads with a cumulative cap; [media.ts:288–297](../../src/ai/tools/adapters/media.ts#L288-L297) still buffers provider text responses.
- **Suggestion:** Add a shared streamed response reader with cumulative byte limits, cancellation and a deadline through EOF; test chunked, missing-length and slow-body cases locally. **Confidence: High** for the cited paths; memory exhaustion was not reproduced.

### 6 — P2: employee presence request limit is not enforced on the stream

- [src/app/api/employee/presence/route.ts:38–53](../../src/app/api/employee/presence/route.ts#L38-L53) checks `Content-Length` and then calls `req.json()`. Missing or understated headers and chunked bodies can bypass the declared 2 KiB limit; the per-account limiter does not bound a single body.
- This independently confirms original R-06. [src/lib/request-body.ts:13–45](../../src/lib/request-body.ts#L13-L45) already provides a streamed reader. **Confidence: High**; no oversized request was sent.

### 7 — P2: phase/status write atomicity and race leads

- [src/lib/project-phase-service.ts:38–69](../../src/lib/project-phase-service.ts#L38-L69) reads project/phase state before the ungated transaction. The [gated path](../../src/lib/project-phase-service.ts#L151-L196) reads inside the transaction, uses compare-and-set and [sets `behavior: "immediate"`](../../src/lib/project-phase-service.ts#L255-L273). The ungated path can race; no concurrent overwrite was reproduced.
- [src/features/projects/infrastructure/remote-action-service.ts:198–213](../../src/features/projects/infrastructure/remote-action-service.ts#L198-L213) inserts a status request and activity separately. A second-write failure can leave partial state. The [staff action test](../../tests/integration/project-status-request-actions.test.mjs#L102-L124) explicitly asserts that an activity failure leaves the request inserted, so changing this policy should be deliberate and consistent across both paths. The cited test is for the staff action, not a dynamic remote-action reproduction.
- **Suggestion:** Move relevant reads into the transaction and use CAS/`BEGIN IMMEDIATE` where needed; decide whether request plus audit must be atomic, then add deterministic concurrency/fault-injection tests. **Confidence: Medium** for downstream race impact; **High** for separate writes.

### 8 — P3/policy: forced-password checks are inconsistent across employee APIs

- [Chat GET](../../src/app/api/employee/chat/route.ts#L58-L74) and [presence GET/POST/DELETE](../../src/app/api/employee/presence/route.ts#L28-L63) check the employee session but not `mustChangePassword`; [chat POST](../../src/app/api/employee/chat/route.ts#L81-L89) checks it. [Workstation pages](../../src/app/employee/%5BemployeeId%5D/workstation/page.tsx#L17-L25) redirect forced-password sessions.
- Data remains scoped to the signed-in employee and linked bot; this is not a staff-session escalation or disclosure finding. Align API policy if the product intends a single forced-password boundary. **Confidence: High** for inconsistency; impact is policy-level.

### Narrative follow-up — P2 conditional: sandbox route returns `ok: true` for failed worker results

- [src/app/api/sandbox-exec/runs/route.ts:181–193](../../src/app/api/sandbox-exec/runs/route.ts#L181-L193) returns HTTP 200/`ok: true` for any result returned by the client. [The transport](../../src/lib/sdlc-harness/sandbox-exec-transport.ts#L185-L200) accepts `failed`, `cancelled` and `timed_out` as valid signed worker results. The [route test](../../tests/integration/sandbox-exec-route.test.mjs#L434-L450) only asserts the succeeded case.
- This can be intentional if `ok` means “transport succeeded,” but callers must not mistake it for execution success. Document the distinction or return a separate outcome; add failed/timed-out cases. The route is default-off and requires a real staff session. **Confidence: High** for response semantics; consumer impact is unverified.

## Resolved leads and operational notes

- **Employee prompt audience:** [visibleContexts](../../src/lib/contexts.ts#L39-L43) is applied with the linked bot’s rank in [employee-chat-assistant.ts:49–62](../../src/lib/employee-chat-assistant.ts#L49-L62). The read model loads all documents, but the reviewed prompt path filters them. No rank-audience disclosure was found; this does not resolve original R-01’s separate staff chat-key authorization issue.
- **Replay caches:** [sidecar/app/cache.py:67–101](../../sidecar/app/cache.py#L67-L101), [sandbox-worker/auth.py:80–116](../../sandbox-worker/auth.py#L80-L116), and [sandbox-worker/exec_server.py:123–139](../../sandbox-worker/exec_server.py#L123-L139) use process-local state; restart clears it. The sidecar currently performs only a no-op. Treat shared replay protection as operational hardening if scaling, not a confirmed current vulnerability.
- **Sandbox route CSRF lead:** No explicit CSRF token check was found in [the sandbox route](../../src/app/api/sandbox-exec/runs/route.ts#L129-L159); staff cookie settings include [SameSite Lax](../../src/features/identity/infrastructure/session.ts#L49-L55). No concrete cross-site exploit was established, so it is not promoted to a finding here.
- **Maintenance:** [package.json](../../package.json#L62-L90) declares Next as the caret range `^16.4.6` (the [lockfile](../../package-lock.json#L8018-L8022) resolves it to exactly `16.4.6`); `eslint-config-next` is pinned exactly to `16.2.6`. [sandbox-worker/README.md:82–90](../../sandbox-worker/README.md#L82-L90) says no route invokes the client yet, but [the staff route exists](../../src/app/api/sandbox-exec/runs/route.ts#L181-L193). `debug.log` is a benign tracked Crashpad artifact already noted in peer review 1 F9.

## Cross-review priority and next steps

1. Keep original R-01 (staff/employee chat boundary) and peer review 1 F1 (tools URL) as the active P1 application issues; neither is fixed by this documentation.
2. Before enabling CLI or the real sandbox toolchain, address the corresponding conditional P1 confinement gaps and add local vanilla JavaScript tests or safe static guards where applicable.
3. If legacy remote execution is enabled, distinguish failed execution from success; add failed/timed-out sandbox response tests if that route is enabled.
4. Address outbound streaming, presence body bounds and transactional integrity; keep the forced-password inconsistency as a policy cleanup.
5. Do not extend external RASQ integration. Carry its fail-closed and unknown-status lessons into the future native Agentic Test Management feature.

## Verification performed for this assessment

- Eight dependency-free Node source checks passed: CLI allowlist/`node -e` evidence, legacy result semantics, sandbox route/status and isolation, outbound buffering, presence/forced-password gates, phase/status integrity, RASQ mapping, and prompt/replay paths. Documentation validation passed for 189 links/anchors across all three review files.
- `node --test tests/architecture/architecture-ratchets.test.mjs` passed all 3 tests; `git diff --check` passed. No application build, full application suite, browser suite, Python suite, live RASQ call or exploit reproduction was run. The peer’s own report states that it was static and ran no tests.
