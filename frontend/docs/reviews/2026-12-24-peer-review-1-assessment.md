# Peer review 1 — assessment and reconciliation

## Scope and disposition

- Peer review supplied by the user on 2026-12-24; it reports reviewing source commit `a013b0efae0806f0b3b2e6f4506440ee19d64344`.
- This assessment is a targeted static cross-check against the checkout, not a runtime reproduction or an endorsement of every claim. No application build, browser suite, Python suite or dependency installation was run.
- The most important new finding is **F1: the CEO tools console posts to a route that does not exist**. It is a P1 user-visible defect with static confirmation; no application fix is included in this documentation change.
- **GitHub Actions remains intentionally disabled** because the account is limited from running Actions. Local vanilla JavaScript/Node scripts are accepted implementation evidence; no GitHub workflow is recommended. The future direction for RASQ remains an **Agentic Test Management feature in RIMORA**, not further external integration.
- The [original local review](2026-12-24-static-review.md) remains the baseline. Peer F IDs are preserved below for comparison with the [peer review 2 assessment](2026-12-24-peer-review-2-assessment.md) and the [final review](2026-12-24-final-review.md), which reconciles both assessments against the target architecture and clean-code rules.

## Priority summary

| Priority | Peer finding | Disposition |
| --- | --- | --- |
| **P1** | F1 — CEO tools URL mismatch | **Confirmed statically.** Fix the URL and add a local vanilla JavaScript route-contract guard. |
| **P1** | F3 — referenced documentation absent | **Confirmed, with corrections.** Overlaps original R-02; the review document now exists, but root README and referenced ADR/testing documents remain absent. |
| **P2** | F13 — employee mutation limits are not durable | **Confirmed, with correction.** Swarm and fallback already have process-local limits; none of the three routes uses the durable helper. |
| **P2** | F8 — process write queue has no timeout | **Mechanism confirmed; outage unproven.** It affects callers of the shared lock, not literally every write. |
| **P2** | F4 — UI/critical-journey coverage gap | **Partly confirmed, with corrections.** No dedicated component rendering harness found; root `/` is exercised by chat voice, and `/chats` is in the staff smoke list. The tools console has no browser journey. |
| **P2** | F5 — two large avatar assets | **Confirmed.** Both public GLBs are about 11–12 MB and declare no Draco/Meshopt compression; the under-1 MB target is an estimate. |
| **P2** | F6 — logging/telemetry gaps | **Confirmed as a gap.** 142 `console.*` calls; OTel is opt-in and off by default. A structured logger is worthwhile; enabling a collector is optional. |
| **P2/P3** | F10 — demo mode invisible to probes | **Confirmed as observability gap, with narrower impact.** The health/readiness contract exposes database state only; demo mode is exact-match and non-production, and many writes explicitly refuse demo access. |
| **P2/P3** | F11 — caret ranges on Drizzle RCs | **Confirmed.** The lock currently resolves both packages to `1.0.0-rc.5-ab785fc`; pin the intended resolved version, not blindly `1.0.0-rc.5`. |
| **P3** | F7 — Python suites outside Node gate | **Confirmed, with count correction.** Eight sandbox-worker test modules and seven sidecar test modules plus a helper; optional local Python verification is sensible for Python changes, not a requirement for JS-only implementation evidence. |
| **P3** | F9 — missing 404 page and tracked crash log | **Confirmed.** Both are small cleanup items; no deletion is part of this assessment. |
| **P3** | F12 — ratchet ceilings and large files | **Confirmed.** The ratchet blocks growth but does not schedule reductions; `scene.ts` is 2,673 lines and `AgentsConsole.tsx` is 1,812. |
| **P3** | F14 — DX gaps | **Partly confirmed.** Node/formatter pinning and hardcoded browser base URL are observable; the `allowedDevOrigins` scheme issue is unverified. |
| **Not a finding** | F2 — no GitHub CI | **Intentionally disabled by the user.** Do not add GitHub Actions; use local Node/vanilla JavaScript evidence instead. |

## Detailed reconciliation

### F1 — P1: CEO tools console posts to a nonexistent route

- [src/components/office/ToolsLauncher.tsx:90–107](../../src/components/office/ToolsLauncher.tsx#L90-L107) posts to `/api/tools/run`; the list call at [line 56](../../src/components/office/ToolsLauncher.tsx#L52-L60) already uses `/api/tools`.
- The real handler is [POST in src/app/api/tools/route.ts:36](../../src/app/api/tools/route.ts#L36-L65). `src/app/api/tools/run/route.ts` does not exist, and [next.config.ts:13–19](../../next.config.ts#L13-L19) defines no rewrite. The existing [direct-tool integration test](../../tests/integration/direct-tool-run-read-model.test.mjs#L82-L99) calls `runDirectTool()` directly, not the browser URL. The launcher is rendered only for the owner-CEO on the [office page](../../src/components/office/OfficeView.tsx#L1373-L1375).
- The component catches JSON parse failures and falls back to a generic error. The route mismatch is confirmed statically; the actual browser response and rendered message were not exercised here.
- **Suggestion:** Change the POST URL to `/api/tools`. Add a dependency-free local JavaScript route-contract test that checks browser API literals against tracked handlers and, where feasible, exported methods. Add a focused journey for a read-only owner-CEO tool; Playwright is optional, not a GitHub prerequisite. This is separate from original R-08, which concerns top-level JSON validation on the same route.

### F2 — Not a finding: GitHub Actions is intentionally disabled

- The peer’s absence claim is correct, but the recommendation to add a workflow conflicts with the user’s stated account limitation. Do not add GitHub Actions or frame its absence as a release defect.
- [package.json:22–27](../../package.json#L22-L27) already defines `npm run check` and `npm test`. `npm run test:e2e` is separate and optional. The [Docker sandbox runner](../../docker/test-sandbox/run.sh#L97-L119) runs typecheck/lint, `npm test`, and optional build/Playwright; its `all` profile does not explicitly invoke `lint:arch`. Use `npm run check` as the canonical local gate when dependencies are available.

### F3 — P1: missing referenced documentation

- This overlaps original R-02. At the peer’s reviewed commit, root `README.md` and `docs/` were absent. The current checkout now has this review documentation, but still lacks `README.md`, `docs/adr/`, `docs/testing/tier1-3-verification.md` and `docs/architecture/langchain-and-delegation-loops.md`.
- The peer says seven ADR IDs are cited; a targeted search under `src/`, `scripts/` and `tests/` found **10 distinct IDs**: `ADR-0005`, `0007`, `0008`, `0011`, `0012`, `0013`, `0022`, `0023`, `0030`, `0042`. The [ratchet baseline](../../tests/support/ratchet-baseline.json#L1-L17) and [architecture tests](../../tests/architecture/architecture-truth.test.mjs#L9-L12) still reference absent documentation.
- **Suggestion:** Restore canonical docs or deliberately revise tests and comments to use tracked paths; do not treat this report as a substitute for those references.

### F4 — P2: UI and critical-journey coverage is thin, but the peer overstates the gap

- No dedicated React component rendering harness was found; [the test reference search](../../tests/architecture/architecture-boundaries.test.mjs#L15-L25) mostly scans component imports as architecture evidence. The checkout has **three browser spec files plus one helper**: [app-smoke.spec.ts](../../tests/browser/app-smoke.spec.ts#L1-L15), [chat-voice.spec.ts](../../tests/browser/chat-voice.spec.ts#L55-L72), [public-gates.spec.ts](../../tests/browser/public-gates.spec.ts) and [sign-in.ts](../../tests/browser/sign-in.ts).
- The peer says `/chats` is omitted and that the browser suite skips `/`; both are inaccurate as written. `/chats` is explicitly in `STAFF_ROUTES`; `chat-voice.spec.ts` opens `/?panel=chat`. The valid gap is that the staff smoke list omits several pages and there is no tools-console journey. The root is exercised only for the chat panel in the inspected browser specs.
- **Suggestion:** Add a focused local route-contract test for F1; then add critical browser journeys as useful, without making a framework or GitHub workflow a prerequisite. Expand smoke coverage deliberately; parameterized routes need valid fixture IDs. The peer’s accessibility suggestion is optional.

### F5 — P2: public avatar GLBs are large and uncompressed

- [employee-avatar-glb.ts:21–24](../../src/components/employee/employee-avatar-glb.ts#L21-L24) references [public/glb/avatar_male.glb](../../public/glb/avatar_male.glb) and [public/glb/avatar_female.glb](../../public/glb/avatar_female.glb). Static GLB parsing found:

| Asset | Raw bytes | Gzip bytes (Node zlib) | Draco/Meshopt declared |
| --- | ---: | ---: | --- |
| `public/glb/avatar_male.glb` | 11,774,812 | 5,301,430 | No |
| `public/glb/avatar_female.glb` | 11,615,328 | 6,238,564 | No |
| `glb/avatar/low_poly_male.glb` | 42,860 | 6,559 | No |
| `glb/avatar/low_poly_female.glb` | 42,528 | 6,589 | No |

- The peer’s “gzip to 5.2 MB” is approximately true for the male asset only; the female asset is larger after gzip. The under-1 MB post-optimization target is an estimate, not a measured result.
- **Suggestion:** Optimize a copy, compare visual quality and animation, then add a local asset-size check if accepted. Preserve or document the separate low-poly source files; do not delete them solely because they are not referenced by the current public avatar loader.

### F6 — P2: logging is largely unstructured; OTel is opt-in

- The targeted count matched 142 `console.*` calls: 122 `error`, 12 `warn`, 7 `info`, 1 `log`. The [ratchet baseline](../../tests/support/ratchet-baseline.json#L1-L17) records that no platform logger exists. [Observability config](../../src/platform/config/observability.ts#L10-L13) and [instrumentation](../../src/instrumentation.ts#L10-L16) require exact `RIMORA_OTEL_ENABLED="true"`.
- **Suggestion:** A small structured logger with redaction and trace correlation is useful. Keep OTel optional unless the product explicitly changes that policy; enabling a collector by default is not required by this assessment. Original R-10 separately records runtime telemetry dependency packaging.

### F7 — P3: Python suites are outside the Node gate

- [package.json](../../package.json#L24-L43) has no Python suite task; `test:sidecar` is a Node cross-trace test, not the Python sidecar suite. [docker/test-sandbox/run.sh](../../docker/test-sandbox/run.sh#L97-L119) runs Node commands only.
- The peer’s count is inaccurate: [sandbox-worker/tests](../../sandbox-worker/tests) has **8** `test_*.py` modules; [sidecar/tests](../../sidecar/tests) has **7** `test_*.py` modules plus `helpers.py`.
- **Suggestion:** Keep local Python checks available for Python changes, for example the [sandbox-worker command](../../sandbox-worker/README.md#L97-L105) and the [sidecar pytest command](../../sidecar/README.md#L37-L44). Do not require Python in every JavaScript implementation’s evidence unless the change touches it.

### F8 — P2: shared write queue has no timeout; no outage was observed

- [src/lib/db/process-lock.ts:3–9](../../src/lib/db/process-lock.ts#L3-L9) chains promises without a timeout. [The durable rate limiter](../../src/features/identity/infrastructure/rate-limit.ts#L95-L125), [approval transactions](../../src/features/approvals/infrastructure/remote-approval-store.ts#L190-L205), and [SDLC async tasks](../../src/lib/sdlc-harness/async/tasks.ts#L72-L82) use it; not every database write does.
- [SQLite retries](../../src/lib/db/retry-sqlite.ts#L16-L27) bound retry attempts, not queue wait. The peer’s mechanism is valid, but the user-visible outage remains untested.
- **Suggestion:** Add bounded acquisition, queue-depth visibility and a local deterministic test. Do not merely wrap the returned promise in `Promise.race`: a queued operation could still execute after a timeout. Preserve serialization and ensure a timed-out caller cannot later mutate unexpectedly.

### F9 — P3: missing 404 page and tracked crash log

- [src/app/error.tsx](../../src/app/error.tsx) and [src/app/loading.tsx](../../src/app/loading.tsx) exist; `src/app/not-found.tsx` does not. `debug.log` is tracked and is 314 bytes. No application change was made here.
- **Suggestion:** Add an app-styled 404 page and remove/ignore the machine artifact when cleanup is authorized.

### F10 — P2/P3: demo mode is not visible to probes

- [src/platform/auth/session-rules.ts:6–12](../../src/platform/auth/session-rules.ts#L6-L12) enables demo only for exact `AUTH_DISABLED=1` and non-production `NODE_ENV`. [Health](../../src/app/api/health/route.ts#L5-L8) and [readiness](../../src/app/api/ready/route.ts#L5-L9) expose database state only. The [browser contract](../../tests/browser/app-smoke.spec.ts#L42-L50) currently asserts exact `{ ready: true }`.
- The peer’s claim that every action is open is too broad: [demo refusal rules](../../src/platform/auth/session-rules.ts#L34-L39) and guarded actions explicitly refuse many writes. The valid risk is that a non-production deployment could silently expose staff reads and demo-permitted operations.
- **Suggestion:** Log demo mode prominently at boot; consider an additive readiness field only after updating the existing contract/tests. Do not change the demo escape hatch itself.

### F11 — P2/P3: Drizzle release candidates have caret ranges

- [package.json:61–64](../../package.json#L61-L64) and [84–89](../../package.json#L84-L89) declare `^1.0.0-rc.5` for both `drizzle-orm` and `drizzle-kit`. [package-lock.json](../../package-lock.json) resolves both to `1.0.0-rc.5-ab785fc`; `deepagents` is already exactly `1.17.1`.
- `npm ci` is reproducible with the current lockfile, but a future dependency update can move the RC range. The peer’s suggested exact `1.0.0-rc.5` is not the currently locked version; pin the intended resolved version if preserving today’s behavior, or deliberately update and test migrations first.

### F12 — P3: ratchet ceilings do not schedule reductions

- [tests/support/ratchet-baseline.json](../../tests/support/ratchet-baseline.json#L4-L22) records ceilings including 42 large files, 31 components over 300 lines and 72 `useState` calls in one component. `src/components/office/scene.ts` is 2,673 lines; `src/components/agents/AgentsConsole.tsx` is 1,812; `src/components/office/panels.tsx` is 1,783.
- The [architecture ratchet](../../tests/architecture/architecture-ratchets.test.mjs#L48-L90) already detects improvements and reports where ceilings could be lowered. The peer’s recommendation to extract one file per iteration is reasonable; it is maintenance, not a demonstrated outage.

### F13 — P2: employee limits are process-local, not absent

- [Swarm](../../src/app/api/employee/smart-workstation/swarm/route.ts#L53-L73) has a 12/min process-local limiter and applies it to [POST](../../src/app/api/employee/smart-workstation/swarm/route.ts#L122-L130). [Fallback](../../src/app/api/employee/smart-workstation/fallback/route.ts#L9-L18) has a 30/min process-local limiter and applies it to [POST](../../src/app/api/employee/smart-workstation/fallback/route.ts#L72-L79) and [PATCH](../../src/app/api/employee/smart-workstation/fallback/route.ts#L98-L103). [Presence](../../src/app/api/employee/presence/route.ts#L10-L23) has a 120/min process-local limiter.
- All three maps clear globally at a size threshold; none uses the [durable rate-limit helper](../../src/features/identity/infrastructure/rate-limit.ts#L95-L125). The peer’s wording “no limiter” is false; the durable/multi-process gap is valid. Original R-06 separately covers presence’s body-size bypass.
- **Suggestion:** Consider the durable helper for mutations and presence, preserving the documented heartbeat headroom. At minimum avoid clearing counters for everyone at the map-size threshold. Add local burst and restart/multi-process tests as appropriate.

### F14 — P3: DX gaps, with one unverified claim

- No `.nvmrc`, `.node-version` or `.editorconfig` is tracked. [package.json:99–101](../../package.json#L99-L101) only specifies Node `>=22`; [Dockerfile:12](../../Dockerfile#L12-L18) pins `22.23.5-alpine3.24`. [tests/browser/app-smoke.spec.ts:4](../../tests/browser/app-smoke.spec.ts#L1-L6) hardcodes the base URL separately from [playwright.config.ts:10](../../playwright.config.ts#L7-L14).
- [next.config.ts:18](../../next.config.ts#L13-L19) supplies `http://localhost:3000` to `allowedDevOrigins`. The peer flags the scheme; this was not runtime-verified and should not be treated as a confirmed defect.
- **Suggestion:** Pin Node for contributors, add minimal editor conventions, and use the configured browser base URL; confirm Next’s origin behavior before changing it.

## Recommended order

1. F1: fix the tools URL and add a local vanilla JavaScript route-contract guard.
2. Original R-01: staff/employee chat authorization; original R-02/F3: restore or reconcile missing documentation references.
3. F13 plus original R-06: durable employee limits and bounded presence parsing; F8: bounded lock acquisition with a deterministic test.
4. F4: close the tools-console/browser coverage gap; F5: optimize and measure avatar assets.
5. F6, F10, F11 and F12: logging, demo visibility, dependency pinning and scheduled extraction; F7/F9/F14 as scoped cleanup.

No GitHub Actions workflow, external RASQ integration work or application fix is included in this assessment.

## Verification performed for this assessment

- `node --test tests/architecture/architecture-ratchets.test.mjs` — 3 tests passed, including the current 142-console-call, 31-component and 72-`useState` ceilings.
- Dependency-free Node built-in checks confirmed the F1 route mismatch, documentation/test inventory corrections, GLB headers and sizes, locked Drizzle versions, and employee in-memory limiters.
- Local documentation checks validate relative source links, line anchors, peer IDs and formatting. No full application suite, build, browser suite or Python suite was run.
