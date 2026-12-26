# RIMORA static code review — 2026-12-24

## Scope and status

- Reviewed branch: `arena/ad6042a8-rimora`.
- Reviewed source commit: `a013b0efae0806f0b3b2e6f4506440ee19d64344` (`Initial Commit`).
- Method: read-only source, schema, migration, test, configuration and lockfile inspection. No dependency installation, application build, application tests, browser run, live RASQ call or dependency audit was performed as part of the source review.
- This is a prioritized review and a set of suggestions, not an implementation, a penetration test or a claim that the existing test suite passes. Source locations refer to the reviewed commit; later changes may move them.
- The checkout was clean at the start of the review. This document does not change application behavior or remove the legacy RASQ adapter.
- [Peer review 1 assessment](2026-12-24-peer-review-1-assessment.md) records independently checked additions and corrections, including the P1 CEO tools URL mismatch. [Peer review 2 assessment](2026-12-24-peer-review-2-assessment.md) covers CLI and sandbox confinement, remote result semantics, streaming limits and transactional integrity. The [final review](2026-12-24-final-review.md) reconciles both assessments against the proposed target architecture and 12 clean-code rules.

## Product direction and corrections

1. **GitHub Actions is intentionally disabled.** The account is limited by GitHub from running Actions. The absence of `.github/workflows` is **not a finding**; do not add a workflow or make GitHub Actions a prerequisite. Local vanilla JavaScript/Node test scripts are acceptable implementation evidence. The existing `npm test` invokes Node's built-in `node --test` runner through the repository's loader; focused `.mjs` tests and their local command/output are appropriate evidence. An optional browser or Python suite does not replace that agreement.
2. **There will be no further external RASQ integration.** The future direction is to deliver **RASQ as an Agentic Test Management feature in RIMORA**. The two external-adapter observations below are retained as historical evidence only; they are not active release blockers and are not recommendations to extend the external integration. The native feature should avoid carrying forward false-positive verdicts or silent evidence loss. No implementation or migration of that feature is part of this document.

## Scorecard

Subjective static ratings: **1 = poor, 10 = excellent**. They are not measured coverage, a test result or a production-readiness certification.

| Area | Score | Assessment |
| --- | ---: | --- |
| Architecture and boundaries | 7/10 | Feature-oriented structure, explicit ports, server-only modules and architecture enforcement; some legacy/global access remains. |
| Security and authorization | 6/10 | Distinct principals and revocable opaque sessions are good; staff chat lookups do not enforce that separation. |
| Correctness and data integrity | 6/10 | Project mode persistence and uniqueness need attention; legacy verification observations are recorded separately. |
| Test engineering | 7/10 | Broad test inventory and scratch-database fixtures; several cross-boundary cases are missing. No suite was run. |
| Operations and local verification | 6/10 | Docker/Compose and local Node scripts exist; telemetry packaging needs verification. Intentional absence of GitHub Actions is not penalized. |
| Documentation | 2/10 | The root README and several documentation paths referenced by tests were absent at the reviewed commit. This review file does not restore them. |
| **Overall** | **6/10** | Strong foundations; address the authorization boundary and local verification gaps first. |

## Active findings — priority order

Effort is an estimate, not a commitment: **S** = half a day to one day; **M** = two to four days; **L** = one to two weeks. Confidence is for the static diagnosis; runtime effects are explicitly qualified where not exercised.

### R-01 — P1: Staff can access or mutate employee chat when the thread key is known

- **Evidence:** [src/lib/chat-sessions.ts:67–79](../../src/lib/chat-sessions.ts#L67-L79), [99–126](../../src/lib/chat-sessions.ts#L99-L126) and [142–189](../../src/lib/chat-sessions.ts#L142-L189); [src/app/api/chat/route.ts:119–145](../../src/app/api/chat/route.ts#L119-L145) and [190–206](../../src/app/api/chat/route.ts#L190-L206); [src/features/chat/server/actions.ts:24–58](../../src/features/chat/server/actions.ts#L24-L58).
- **Impact:** Staff session lookups and mutations use the key alone. The staff key pattern accepts employee `emp-UUID` keys. A staff caller that knows the key and matching bot ID can read messages or POST to that employee conversation; staff actions can rename, archive or steer it. The key is random, but possession is not authorization. The [schema explicitly promises separation](../../src/platform/db/schema/chat.ts#L48-L55); the [employee repository already refuses another principal](../../src/features/employee/infrastructure/chat-sessions.ts#L16-L20). The [existing employee integration test](../../tests/integration/employee-chat-route-characterization.test.mjs#L99-L112) tests another employee, not staff crossover.
- **Suggestion:** Scope staff lookups and mutations to the staff owner, bot and `employeeAccountId IS NULL`; return 404 on mismatch. Preserve explicit legacy handling if needed. Add cross-principal GET, POST, rename, archive and steer tests. **Effort: M. Confidence: High.**

### R-02 — P1: Local architecture tests reference missing documentation

- **Evidence:** At the reviewed commit, `git ls-tree -d HEAD .github docs` returned nothing; no root `README.md` was tracked. [tests/architecture/architecture-truth.test.mjs:9–12](../../tests/architecture/architecture-truth.test.mjs#L9-L12) reads `README.md` and `docs/AI_CONTEXT.md` at module load and [expects `docs/adr/`](../../tests/architecture/architecture-truth.test.mjs#L80-L82). [architecture-tier-targets.test.mjs:31–35](../../tests/architecture/architecture-tier-targets.test.mjs#L31-L35), [architecture-boundaries.test.mjs:165–172](../../tests/architecture/architecture-boundaries.test.mjs#L165-L172) and [sdlc-cost-boundaries.test.mjs:99–110](../../tests/architecture/sdlc-cost-boundaries.test.mjs#L99-L110) reference missing files too. [package.json:24–26](../../package.json#L24-L26) includes these tests in `npm run check`.
- **Impact:** The referenced files are absent independently of GitHub Actions. The architecture suite is expected to fail once dependencies are available; it was not executed in this review. Adding this report under `docs/reviews/` does not restore the paths those tests expect.
- **Suggestion:** Restore the missing documentation or deliberately update the tests to use canonical tracked paths if it was retired. Keep local Node/vanilla JavaScript evidence; **do not add GitHub Actions**. **Effort: M. Confidence: High** for the missing paths; no suite result is claimed.

### R-03 — P2: Project delivery mode is not persisted on the project

- **Evidence:** [src/features/projects/application/creation.ts:84–99](../../src/features/projects/application/creation.ts#L84-L99), [src/features/projects/infrastructure/creation.ts:11–15](../../src/features/projects/infrastructure/creation.ts#L11-L15), [src/platform/db/schema/projects.ts:14–40](../../src/platform/db/schema/projects.ts#L14-L40), [src/platform/db/schema/delegation.ts:28–35](../../src/platform/db/schema/delegation.ts#L28-L35), [src/lib/project-delegation.ts:785–815](../../src/lib/project-delegation.ts#L785-L815).
- **Impact:** Creation passes `deliveryMode` to the project insert, but the project schema has no such column. The queue snapshots it on a delegation run; when queueing is disabled or fails, the choice has no durable project record. The [integration test](../../tests/integration/project-creation-actions.test.mjs#L85-L95) deep-compares a project row without this field. This is not a claim that insertion crashes.
- **Suggestion:** Decide whether the project must retain the choice. If yes, add a migration and field; otherwise remove it from the project insert and document that it is queue-only. Test queue-disabled and queue-failure cases. **Effort: M. Confidence: High** for the mismatch; no runtime insert was exercised.

### R-04 — P2: Active project-code uniqueness is not enforced by the database

- **Evidence:** [src/features/projects/application/creation.ts:80–82](../../src/features/projects/application/creation.ts#L80-L82), [src/platform/db/schema/projects.ts:14–40](../../src/platform/db/schema/projects.ts#L14-L40), [src/features/projects/application/portfolio.ts:35–58](../../src/features/projects/application/portfolio.ts#L35-L58).
- **Impact:** The application precheck is not atomic and the schema has no unique index. Concurrent requests can pass the precheck together. Archived code reuse is intentional; restoration also needs to handle a conflicting active code.
- **Suggestion:** Add a partial unique index on normalized/uppercased active codes, reconcile legacy duplicates and test concurrent creation and restoration. **Effort: M. Confidence: High.**

### R-05 — P2: Employee password changes do not revoke existing sessions

- **Evidence:** [src/features/employee/infrastructure/principal.ts:75–79](../../src/features/employee/infrastructure/principal.ts#L75-L79), [src/features/employee/application/principal.ts:133–139](../../src/features/employee/application/principal.ts#L133-L139), [src/features/employee/infrastructure/session.ts:122–136](../../src/features/employee/infrastructure/session.ts#L122-L136), [src/features/employee/infrastructure/admin.ts:169–175](../../src/features/employee/infrastructure/admin.ts#L169-L175).
- **Impact:** An employee password change updates the password and `mustChangePassword` but does not revoke or rotate existing sessions. Other live sessions can remain valid until expiry. Admin-initiated reset already revokes all sessions.
- **Suggestion:** Revoke other sessions atomically with the password change and deliberately preserve or replace the caller’s session. Test with two sessions. **Effort: S. Confidence: High.**

### R-06 — P2: Employee presence reads unbounded request bodies

- **Evidence:** [src/app/api/employee/presence/route.ts:38–52](../../src/app/api/employee/presence/route.ts#L38-L52), [src/lib/request-body.ts:13–45](../../src/lib/request-body.ts#L13-L45), [tests/contract/contract-route-surface.test.mjs:74–93](../../tests/contract/contract-route-surface.test.mjs#L74-L93).
- **Impact:** The route checks `Content-Length` and then calls `req.json()`; missing or misleading headers bypass the stated 2,048-byte limit. The route is authenticated and rate-limited; this is not a claim of an anonymous or unrestricted endpoint.
- **Suggestion:** Use the existing `readBoundedRequestText` helper and add oversized no-length/chunked tests. **Effort: S. Confidence: High.**

### R-07 — P2: Protected staff APIs redirect to HTML when the cookie is absent

- **Evidence:** [src/proxy.ts:35–46](../../src/proxy.ts#L35-L46), [src/lib/api-guard.ts:13–26](../../src/lib/api-guard.ts#L13-L26), [tests/browser/app-smoke.spec.ts:52–59](../../tests/browser/app-smoke.spec.ts#L52-L59).
- **Impact:** The proxy redirects protected paths, including `/api/chat` and `/api/tools`, to `/login` rather than letting those APIs return their documented JSON 401. The browser test covers `/dashboard`, not an API.
- **Suggestion:** Return JSON 401 for API paths or exempt self-guarding APIs; preserve page redirects. Add anonymous API tests with redirects disabled. **Effort: S. Confidence: High.**

### R-08 — P2: `POST /api/tools` does not validate the top-level JSON shape

- **Evidence:** [src/app/api/tools/route.ts:39–64](../../src/app/api/tools/route.ts#L39-L64), [src/app/api/chat/route.ts:156–164](../../src/app/api/chat/route.ts#L156-L164).
- **Impact:** The tools route dereferences `body.agentId` outside its catch; JSON `null` is likely to become a framework 500 instead of a controlled 400. Staff chat already has an object/array/null guard.
- **Suggestion:** Apply the same shape guard and add HTTP tests for `null`, arrays and primitives. **Effort: S. Confidence: High** for the dereference; response was not runtime-tested.

### R-09 — P2: Employee chat uses one browser-global thread key across accounts

- **Evidence:** [src/components/employee/EmployeeChatPanel.tsx:13–36](../../src/components/employee/EmployeeChatPanel.tsx#L13-L36) and [76–89](../../src/components/employee/EmployeeChatPanel.tsx#L76-L89); [src/features/employee/infrastructure/chat-sessions.ts:16–20](../../src/features/employee/infrastructure/chat-sessions.ts#L16-L20).
- **Impact:** The component caches `rimora.employee-chat.v1` globally and hides a 404 as empty history. If another employee signs in on the same browser, the old thread is refused by the server and the new employee can remain unable to send. The backend blocks the foreign thread; this is not evidence of disclosure.
- **Suggestion:** Scope storage to employee account ID, reset it on principal change and test account switching in a single browser. **Effort: S. Confidence: High.**

### R-10 — P2: Runtime telemetry dependencies are declared dev-only

- **Evidence:** [package.json:78–80](../../package.json#L78-L80), [src/features/telemetry/infrastructure/provider.ts:3–9](../../src/features/telemetry/infrastructure/provider.ts#L3-L9), [src/instrumentation.ts:10–15](../../src/instrumentation.ts#L10-L15), [Dockerfile:15–18](../../Dockerfile#L15-L18) and [49–62](../../Dockerfile#L49-L62), [package-lock.json](../../package-lock.json).
- **Impact:** Both trace SDKs are manifest dev dependencies, although they are imported at runtime when telemetry is enabled. The node SDK is marked dev-only in the lockfile; the base SDK is also reachable transitively. The Docker runner installs production dependencies only. Next bundling could mask the issue, so this is a packaging risk, not a verified production failure.
- **Suggestion:** Move runtime-required SDKs to dependencies and test a production image with telemetry enabled. **Effort: S. Confidence: Medium.**

## Historical RASQ external-adapter observations — not active integration work

The user’s product direction supersedes the earlier recommendation to fix or extend external RASQ integration. The observations below are retained to inform the native **Agentic Test Management** feature; they are not current release blockers or a request to maintain the adapter. No recommendation to add another external integration is intended.

### H-01 — Previously P1: failed per-workflow fetches could be reported as verified

- [src/lib/verification/rasq-client.ts:240–250](../../src/lib/verification/rasq-client.ts#L240-L250) ignores failed per-workflow fetches; [256–288](../../src/lib/verification/rasq-client.ts#L256-L288) computes truncation from successful results and caps only. [src/lib/verification/verdict.ts:103–120](../../src/lib/verification/verdict.ts#L103-L120) can then report `verified` when another workflow’s fetch failed and a passing workflow succeeded.
- **Native-feature lesson:** Do not let partial, failed or unavailable evidence become `verified`. Model completeness explicitly; test mixed success/failure and all-failure cases locally in JavaScript if this behavior is implemented natively. **Static confidence: High; no live call was made.**

### H-02 — Previously P2: accepted review spelling was ignored; empty runs were not guarded

- [src/lib/verification/rasq-client.ts:50–57](../../src/lib/verification/rasq-client.ts#L50-L57) accepts `needs_review` and `needsReview`; [187–198](../../src/lib/verification/rasq-client.ts#L187-L198) reads only `raw[key]` after mapping the status to `needsReview`. A review count supplied as `needs_review` can therefore be dropped. [src/lib/verification/ingest.ts:148–159](../../src/lib/verification/ingest.ts#L148-L159) unconditionally inserts `snapshot.runs.map()` even though [the port permits empty runs](../../src/lib/verification/source.ts#L72-L79); runtime behavior was not exercised.
- **Native-feature lesson:** Define an explicit status vocabulary and normalization policy; make empty evidence safe and distinguish it from a failed or incomplete run. Add local vanilla JavaScript tests for status spelling, conflicts and empty runs if these concepts are retained. **Static confidence: High** for the mapping mismatch; **Medium** for the empty-insert runtime effect.

## Architecture: current and proposed

The diagrams are simplified. The proposed native RASQ feature is a product direction, not an assertion that it already exists.

### Current

```mermaid
flowchart LR
  B["Browser: staff and employee"] --> P["Next proxy, pages and APIs"]
  P --> A["Server actions and route handlers"]
  A --> F["Features: application and infrastructure"]
  F --> D[("SQLite / libSQL via Drizzle")]
  A --> C["Global chat-session lookup and mutation"]
  C --> D
  A --> M["Model gateway, tools and approvals"]
  M --> D
  F --> V["Legacy external RASQ adapter: do not extend"]
  V --> R["External RASQ, optional in current code"]
  W["Node workers"] --> D
  M -. optional .-> S["Python sandbox / sidecar; no database access"]
```

### Proposed target

```mermaid
flowchart LR
  B["Browser: staff and employee"] --> P["Next: page redirects and API JSON 401"]
  P --> A["Guarded feature ingress"]
  A --> C["Staff / employee scoped chat repository"]
  C --> D[("SQLite: ownership checks and active project-code uniqueness")]
  A --> N["Native RASQ: Agentic Test Management, future"]
  N --> E["Explicit evidence completeness and verdict policy"]
  E --> D
  A --> M["Model gateway, tools and approvals"]
  M --> D
  L["Local vanilla JavaScript / Node evidence scripts"] -. verification .-> A
```

## Suggested roadmap

1. **First:** R-01 chat authorization and R-02 local architecture documentation/test references. Add focused local Node tests for cross-principal chat and verify that the architecture tests can read their referenced documentation.
2. **Next:** R-03 and R-04 project persistence and uniqueness; R-05 through R-09 employee sessions, bounded parsing, API response contracts and account-scoped browser state. Add focused local tests alongside each change.
3. **Then:** R-10 production telemetry packaging. For the future native RASQ feature, carry forward the evidence-completeness and empty-result lessons from H-01/H-02; do not expand external integration.
4. **Optional hardening:** Check security headers at the deployment proxy before adding application-level headers; [next.config.ts:13–19](../../next.config.ts#L13-L19) defines none. Do not assume that the deployed proxy lacks them.

## Strengths worth preserving

- [src/platform/actions/define-action.ts:34–61](../../src/platform/actions/define-action.ts#L34-L61) checks access before validation and centralizes authorization and error handling. [src/platform/actions/access.ts:12–49](../../src/platform/actions/access.ts#L12-L49) distinguishes staff and demo contexts.
- Staff and employee sessions use opaque, revocable DB-backed identifiers and secure/httpOnly/SameSite cookie settings: [staff session](../../src/features/identity/infrastructure/session.ts#L34-L69), [employee session](../../src/features/employee/infrastructure/session.ts#L46-L87).
- The local database config uses a 5-second busy timeout and best-effort WAL: [src/platform/db/client.ts:8–56](../../src/platform/db/client.ts#L8-L56).
- The test inventory includes 220 integration, 60 unit, 37 contract and 25 architecture files; the browser directory has 3 spec files plus 1 helper. The sandbox worker has 8 Python test modules; the sidecar has 7 Python test modules plus 1 helper. The [browser harness](../../scripts/e2e-server.mjs#L8-L19) uses a scratch database. These are inventory counts, not pass results.
- Mermaid is lazy-loaded and serialized, with strict configuration and native SVG labels: [client](../../src/lib/mermaid-client.ts#L21-L45), [configuration](../../src/lib/mermaid-config.ts#L55-L75).

## Verification and evidence

The source review used `git status`, `git diff --check`, `git ls-tree`, source inspection and lockfile inspection; no application build or test suite was run. The checkout was clean before this documentation change.

Existing local commands, for implementation evidence when dependencies are available:

```bash
npm ci
npm run check
npm test
```

A focused local Node test can be run directly, for example:

```bash
node --conditions=react-server --import ./scripts/register-app-loader.mjs --test tests/integration/employee-chat-route-characterization.test.mjs
```

The example is an existing test, not evidence that a new cross-principal test has already been written. No GitHub Actions workflow is requested or recommended. The application build and optional browser/Python suites were not part of the static review.
