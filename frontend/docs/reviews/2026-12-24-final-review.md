# RIMORA final architecture review — 2026-12-24

## Executive decision

The proposed directory tree is **directionally right, but it should be treated as a target dependency architecture, not as a repository-wide folder rename**. RIMORA already has useful feature slices and several good seams: `features/*/domain`, `features/*/application`, `features/*/infrastructure`, `features/*/server`, `features/*/ui`, server-only modules, and `platform/actions/define-action.ts`. Those seams are worth preserving.

The highest-value improvements are to:

1. **Give every legacy `src/lib` module a business owner** and remove the hidden `@/db` / `@/db/schema` access paths.
2. **Make the dependency direction executable**, rather than merely documenting Clean Code Architecture.
3. **Turn Next.js pages, route handlers, server actions, and worker entrypoints into thin adapters** around application use cases.
4. **Separate provider infrastructure, product tooling, prompts, telemetry, and UI contracts** instead of moving each folder wholesale.
5. **Migrate in vertical slices behind temporary compatibility forwarders**, with tests and a decreasing architecture baseline.

A big-bang move of the current 910 source files would increase risk without improving the design. The proposed `app` / `components` / `features` / `platform` / `shared` / `workers` shape is a good target; the order and ownership of the move matter more than the names.

## Scope, evidence, and limits

- Reviewed checkout: `ee328972c976d0376ac4fbddfae24a67db0073f7` on `arena/530b8e41-rimora`.
- Inputs read first: [static review](2026-12-24-static-review.md), [peer review 1 assessment](2026-12-24-peer-review-1-assessment.md), and [peer review 2 assessment](2026-12-24-peer-review-2-assessment.md).
- The earlier reviews describe an earlier source commit (`a013b0e…`). That object is not present in this grafted checkout. This final review therefore uses the attached checkout for current file paths and representative evidence, and treats the earlier findings as historical inputs to reconcile—not as proof that every old line number or test result still applies.
- This is a **static architecture review**, not an implementation, penetration test, production-readiness certification, or claim that the application builds. `node_modules` and `tests/` are absent from this checkout, so no dependency installation, Next.js build, Node suite, Playwright suite, Python suite, live provider call, or exploit reproduction was performed.
- Current static inventory: 910 files under `src`, including 346 feature files, 237 `src/lib` files, 98 component files, 32 route handlers (31 under `src/app/api`), and 42 pages. A static scan found 187 entries in `scripts/architecture/legacy-edges.json` (176 database-boundary entries and three recorded cycles), plus 60 legacy size ceilings in `scripts/architecture/legacy-sizes.mjs`.

These limitations matter: the review can identify structural improvements and source-level risks, but it cannot certify runtime behavior or test coverage.

## Recommended target and dependency rules

The detailed file-level target, ownership mapping, and migration slices are in [target-file-structure.md](../architecture/target-file-structure.md). The additional peer target-layout review supplied in chat is incorporated there with the corrections noted in that document.

Keep the proposed broad shape, with one explicit rule for each layer:

```text
src/
├── app/                         # Next.js delivery and composition only
│   ├── layout.tsx
│   ├── globals.css
│   ├── error.tsx
│   ├── loading.tsx
│   ├── (staff)/                 # existing URLs remain stable
│   ├── employee/
│   ├── login/
│   └── api/                     # thin HTTP adapters
│
├── components/
│   ├── ui/                      # generic, reusable design-system primitives
│   └── layout/                  # presentational AppShell / ThemeSwitcher
│
├── features/
│   ├── <bounded-context>/
│   │   ├── domain/              # pure entities, invariants, and policies
│   │   ├── application/         # use cases and injected ports
│   │   ├── infrastructure/      # Drizzle, HTTP, provider, filesystem adapters
│   │   ├── server/              # Next server-action/API composition
│   │   ├── ui/                  # feature-specific client components
│   │   └── index.ts             # small, explicit public API
│   ├── agents/
│   ├── approvals/
│   ├── audit/
│   ├── chat/
│   ├── delegation/
│   ├── delivery/                # SDLC harness, artifacts, gates, async work
│   ├── employee/
│   ├── finance/
│   ├── identity/
│   ├── knowledge/
│   ├── meetings/
│   ├── notifications/
│   ├── projects/
│   ├── retrieval/               # retrieval/evidence contracts and adapters
│   ├── telemetry/               # product read models and cost policy
│   ├── tooling/
│   ├── tour/
│   ├── visual-guide/
│   ├── workflows/
│   └── workspace/
│
├── platform/                    # technical infrastructure only
│   ├── ai/                      # server-only provider gateway and transport
│   ├── telemetry/               # OpenTelemetry SDK setup and exporters
│   ├── auth/
│   ├── config/                  # typed environment access
│   ├── db/                      # client, migrations, generic persistence helpers
│   ├── http/                    # bounded bodies, JSON responses, errors
│   ├── logging/
│   ├── actions/
│   └── errors/
│
├── shared/                      # pure, genuinely cross-cutting contracts only
└── workers/                     # Node process composition roots
    ├── supervisor.ts
    ├── meetings/
    ├── delegation/
    └── delivery/
```

The dependency direction should be:

```mermaid
flowchart LR
  Browser --> App["Next app: pages and route handlers"]
  App --> Server["feature server / ingress adapter"]
  Server --> UseCase["application use case"]
  UseCase --> Domain["domain rules"]
  UseCase --> Ports["injected ports"]
  Server --> Infra["feature infrastructure adapter"]
  Infra --> Platform["platform adapters: AI, DB, HTTP, telemetry"]
  Platform --> DB[("SQLite / libSQL")]
  UI["feature UI"] --> Contracts["feature contracts / DTOs"]
  App --> UI
  Workers["Node workers"] --> Server
  Workers --> Infra
```

The important constraints are:

- `shared` and feature `domain` modules do not import Next, React, Node built-ins, Drizzle, or infrastructure.
- Feature `application` modules depend on their own domain, shared contracts, and ports—not on infrastructure or framework adapters.
- Feature `infrastructure` may implement those ports using platform adapters and Drizzle; it is server-only.
- Feature `server` and `app` compose use cases and adapters. They may contain transport authentication, HTTP parsing, and response mapping, but not business rules; authorization policy remains in the application/domain layer or an identity port.
- Feature `ui` depends on feature contracts and generic UI primitives, never on `infrastructure`, `platform`, or the database.
- Cross-feature dependencies go through an explicit public API or an injected port. Direct cross-feature imports of another feature's `infrastructure` are not an acceptable shortcut. A feature `index.ts` is a narrow public API, not a re-export of every internal module.
- `platform` does not import feature business logic, `app`, `components`, `src/ai`, or the legacy `src/lib`. If a platform module needs audit, pricing, or another product capability, receive it through a port.
- `workers` are composition roots, not a second implementation of the web application's use cases.

## Twelve decisions and the reasoning behind them

### 01 — Preserve feature slices; retire `src/lib` by business ownership

**Decision.** Keep the existing feature-oriented structure and move legacy modules into the feature that owns the use case. Do not create a new global `lib` inside each feature, and do not leave `src/lib` as a permanent catch-all.

**Evidence.** The checkout has 346 files under `src/features`, but still has 237 under `src/lib`. Examples include [chat-sessions.ts](../../src/lib/chat-sessions.ts), [project-delegation.ts](../../src/lib/project-delegation.ts), the meeting modules, the employee modules, and the large `src/lib/sdlc-harness` subtree. Some feature modules already have good ports; others simply forward to legacy code, for example [conversations.ts](../../src/features/chat/infrastructure/conversations.ts) forwarding to `@/lib/chat-sessions`.

**Reasoning.** A directory is not clean merely because it is named `features`. The useful unit is a bounded context: project aggregate rules, chat conversation use cases, meeting runtime, employee identity, and SDLC delivery should not all depend on one global library. Moving files without changing ownership would only make the old dependencies harder to find.

**Concrete mapping.**

| Current area | Recommended owner |
| --- | --- |
| `src/lib/chat-*`, `chat-sessions.ts`, staff chat prompt composition | `features/chat/application` for use cases/prompts and `features/chat/infrastructure` for persistence |
| `src/lib/project-*`, project creation/portfolio/read models | `features/projects` |
| `src/lib/project-delegation*`, delegation lifecycle and dispatch | `features/delegation`; keep project aggregate rules in `features/projects` |
| `src/lib/sdlc-harness/**` | `features/delivery` with explicit sub-boundaries; evidence/retrieval contracts belong in `features/retrieval` where appropriate |
| `src/lib/meeting-*`, `meetings.ts` | `features/meetings` |
| `src/lib/employee-*`, `src/lib/employee/**` | `features/employee` |
| `src/lib/tooling/**` | `features/tooling` for product orchestration and `platform/ai` / `platform/http` for generic transport |
| `src/lib/auth/**` | Split generic primitives in `platform/auth` from product policy in `features/identity`; remove duplicate forwarding paths after callers move |

**Acceptance criterion.** Each migrated slice has one owner, no new `@/lib` imports, and a temporary deprecated forwarder only until all callers have moved. A folder move alone is not completion.

### 02 — Make architecture rules enforce the target, not preserve the debt

**Decision.** Replace the current “baseline every violation” approach with explicit tier rules and a scheduled reduction of the baseline.

**Evidence.** [.dependency-cruiser.cjs](../../.dependency-cruiser.cjs) already expresses useful rules for shared/domain/application purity and UI isolation, but [legacy-edges.json](../../scripts/architecture/legacy-edges.json) records 187 allowed edges, including 176 database-boundary edges and three cycles. [legacy-sizes.mjs](../../scripts/architecture/legacy-sizes.mjs) grandfathers files up to 2,673 lines. The architecture check is a ratchet against growth, not yet a schedule for removing the legacy design.

**Reasoning.** Clean Architecture is a set of dependency constraints and testable invariants. A baseline can be a pragmatic transition tool, but if new work can add to it—or if exclusions are used to keep metrics unchanged—it becomes a way to avoid the design rather than implement it.

**Concrete rules to enforce.**

- `shared` and `features/*/domain`: pure; no framework, Node, React, or persistence imports.
- `features/*/application`: no `infrastructure`, Next, React, Node built-ins, Drizzle, or libSQL imports; use injected ports.
- `features/*/ui`: no `infrastructure`, `platform`, `@/db`, or server-only imports.
- `platform`: no imports from `features`, `app`, `components`, `src/ai`, or `src/lib`; depend on shared contracts and other platform modules.
- Cross-feature imports: public feature API or port only, never another feature's internal infrastructure.
- New violations are errors. Existing baseline entries need an owner, an expiry/removal plan, and must be deleted when the corresponding edge is removed; never add a new baseline to make a change pass.
- Lower file-size ceilings as components are extracted. Do not treat a high ceiling as a permanent design decision.

**Acceptance criterion.** The architecture check reports a decreasing number of legacy edges and no new violations, and the rules also cover `platform` and the new `workers` entrypoints.

### 03 — Make Next.js delivery thin; extract chat as the first vertical slice

**Decision.** Keep URLs and response contracts stable, but move business orchestration out of `app/api` and page modules into feature application/server layers.

**Evidence.** [src/app/api/chat/route.ts](../../src/app/api/chat/route.ts) is 430 lines and contains session, prompt, tool-loop, provider, audit, and response concerns; [src/app/api/employee/chat/route.ts](../../src/app/api/employee/chat/route.ts) is 226 lines. The legacy size map records a 287-line chat route function and a 146-line employee chat function. [src/app/api/tools/route.ts](../../src/app/api/tools/route.ts) also mixes HTTP parsing with direct-tool orchestration.

**Reasoning.** Route handlers are the most visible Next.js boundary, but they are not automatically clean just because they live under `app`. When a route knows about Drizzle, prompt construction, tool execution, and provider auditing, authorization and testing become difficult and the same logic tends to be duplicated across chat, MCP, direct tools, and workers.

**Concrete chat slice.**

```text
app/api/chat/route.ts
  -> authenticate/rate-limit/parse bounded HTTP input
  -> call features/chat/server ingress
  -> map the application result to the existing JSON contract

features/chat/server/
  -> compose identity, repositories, prompt/context ports, model gateway,
     tool runner, audit port, and clock

features/chat/application/
  -> chat-turn use case and explicit ports; no Next or Drizzle imports

features/chat/infrastructure/
  -> scoped session/message repositories and other server-only adapters

platform/ai
  -> provider gateway/transport only

platform/http
  -> bounded request text, JSON response, and HTTP error mapping
```

Apply the same pattern to employee chat, meetings, notifications, tools, and sandbox ingress. Reuse the useful access-before-validation and error-mapping ideas in [define-action.ts](../../src/platform/actions/define-action.ts), but define API-specific status/result semantics rather than forcing every HTTP route through a server-action abstraction.

**Acceptance criterion.** A route handler is a small adapter (target the existing 80-line function guideline without a legacy override), has no direct Drizzle/provider/prompt/tool-loop imports, and its route-contract tests prove that URLs, statuses, and DTOs did not change.

### 04 — Separate generic UI, feature UI, and layout composition

**Decision.** Create `components/ui` only for genuinely generic primitives, `components/layout` for presentational shell components, and keep feature-specific client components in `features/*/ui`.

**Evidence.** [components/ui.tsx](../../src/components/ui.tsx) contains useful primitives such as `Chip`, `PageHeader`, and `BotAvatar`, but also imports feature-oriented types from `@/lib/types` and `@/lib/schedule`. [AppShell.tsx](../../src/components/AppShell.tsx) imports a feature server action and feature dashboard/HITL components. Only a small number of features currently have a `ui` directory.

**Reasoning.** A generic design-system component should not need to know a project, employee, or agent DTO. A layout can be a composition root, but if it directly imports server actions and feature panels it becomes another hidden global dependency. The client/server boundary should be explicit rather than incidental.

**Concrete changes.**

- Move generic primitives into small `components/ui/*` modules and give them generic props or contracts in `shared` only when genuinely reusable.
- Move feature-specific avatars, badges, panels, and visualizations into their owning feature's `ui` directory.
- Make `AppShell` presentational and pass navigation/view models and callbacks from the staff layout, or move the composition into a dedicated workspace feature. Do not let a client layout import persistence or infrastructure.
- Treat Three.js office scenes, xyflow workflow editors, and Mermaid viewers as **feature UI adapters** (workspace/workflows/visual-guide), with lazy browser loading and pure domain models outside the component. Do not put those browser libraries in `shared` or the server-only AI platform.

**Acceptance criterion.** No UI module imports infrastructure/platform/database code, and generic UI modules do not import feature DTO barrels. The staff layout remains the composition point for server-provided data and actions.

### 05 — Make `shared` small; give DTOs an owner

**Decision.** Do not turn `shared` into a new global types library. Move feature DTOs to the owning feature and retain only contracts genuinely shared by multiple layers or bounded contexts.

**Evidence.** [src/lib/types.ts](../../src/lib/types.ts) is 989 lines and imports types from several feature barrels while also being imported by UI and legacy modules. It is effectively a global DTO graph. [shared/management-style.ts](../../src/shared/management-style.ts) is a reasonable shared vocabulary, whereas feature-specific meeting/scrum types should be reviewed for actual sharing rather than moved mechanically.

**Reasoning.** A global type barrel creates dependency cycles and hides which bounded context owns a concept. Type-only imports still create architectural coupling. Conversely, over-splitting every DTO into a separate package would create unnecessary friction; the criterion is ownership and reuse, not a rule that every type must live in one folder.

**Concrete changes.**

- Move project DTOs to `features/projects`, chat DTOs to `features/chat`, employee DTOs to `features/employee`, and so on, usually in `domain` or a small feature `contracts.ts` module.
- Keep `shared/result.ts`, `shared/model.ts`, `shared/rank.ts`, `shared/priority.ts`, and tooling envelope contracts only where they are truly cross-cutting and pure.
- Remove `@/lib/types` imports from feature-owned code; use a compatibility re-export only during migration.
- Prohibit Next, React, Drizzle, `server-only`, and infrastructure imports from `shared`.

**Acceptance criterion.** `src/lib/types.ts` is deleted or reduced to a documented temporary forwarder, and the dependency graph no longer has feature barrels importing a global DTO module that imports those same features.

### 06 — Put provider mechanics in `platform/ai`, not product logic

**Decision.** Move `src/ai/model` toward `platform/ai`, but first remove its dependencies on legacy/product modules. Provider transport, endpoint selection, wire shaping, model transforms, and provider tracing belong there; audit records, product prompts, and tool orchestration do not.

**Evidence.** [gateway.ts](../../src/ai/model/gateway.ts) imports `@/lib/ai-calls`, `@/lib/types`, and `@/lib/tooling/ai-adapters` in addition to provider modules. [provider-transport.ts](../../src/ai/model/provider-transport.ts) is a good candidate for a technical transport boundary, but it currently shares error types with legacy AI formatting. [context-prep.ts](../../src/ai/model/context-prep.ts) is server-only and contains a useful provider middleware seam.

**Reasoning.** Moving this folder unchanged into `platform/ai` would violate the proposed platform boundary: the platform would still know about features and `src/lib`. The right move is to inject an audit recorder, context preparer, and tool contracts, while leaving provider-specific wire details in the platform.

**Concrete changes.**

```text
platform/ai/
  index.ts                 # narrow public gateway API
  gateway.ts               # provider-independent application-facing call API
  provider/
    transport.ts           # fetch, deadlines, bounded responses
    endpoints.ts
    text.ts                # provider wire normalization
  transforms/
    model-gateway.ts
    request-shaping.ts
  context-prep.ts          # optional provider middleware behind a port
  tracing/                 # provider span instrumentation
```

Keep prompt composition in the owning feature's application/domain layer and keep audit persistence in the audit/feature infrastructure. Inject those capabilities instead of importing them into the platform.

**Acceptance criterion.** `platform/ai` has no imports from `features`, `app`, `components`, `src/ai` internals, or `src/lib`; provider contract tests and audit redaction tests run against injected ports.

### 07 — Treat tooling, prompts, and retrieval as product capabilities

**Decision.** Split `src/ai/tools` and `src/lib/tooling` by responsibility. Do not put the entire tool registry and all product tools under a generic AI platform folder, and do not leave tooling as only an infrastructure barrel.

**Evidence.** [features/tooling/index.ts](../../src/features/tooling/index.ts) exports many infrastructure functions directly, while [src/lib/tooling/orchestrator.ts](../../src/lib/tooling/orchestrator.ts) is a 615-line server-only orchestrator with Drizzle access, and [src/ai/tools/registry.ts](../../src/ai/tools/registry.ts) registers file, database, CLI, HTTP, media, delegation, RIMORA, GitHub, Jira, and Drive tools.

**Reasoning.** Tool definition, approval policy, orchestration, persistence, and external transport are different responsibilities. Combining them makes authorization and execution semantics hard to test and encourages chat, MCP, direct-console, and worker paths to drift. Prompt policy and retrieval evidence rules are product logic, not provider transport.

**Concrete changes.**

- `features/tooling/domain`: tool contracts, versions, risk/policy vocabulary, and validation rules.
- `features/tooling/application`: submission, approval, execution, and outcome-mapping use cases with ports.
- `features/tooling/infrastructure`: tool request store, approval store, and external adapters.
- `features/tooling/server`: MCP/direct/API ingress composition.
- Generic HTTP/media/provider transport can live in `platform/ai` or `platform/http`; RIMORA product tools should call feature application ports rather than duplicate project/finance/meeting writes.
- Keep prompt builders in `features/chat`, `features/delegation`, or `features/delivery` as appropriate. Keep provider payload formatting in `platform/ai`.
- Keep retrieval contracts in `features/retrieval`, with application ports and infrastructure adapters for vector/graph/native evidence ingestion. The earlier product direction remains: **do not expand the external RASQ integration as part of this restructuring**; carry forward fail-closed evidence completeness and unknown-status handling into any future native Agentic Test Management feature.

**Acceptance criterion.** There is one explicit tool execution path with distinguishable transport, validation, refusal, execution-failure, and success outcomes. Chat, MCP, direct tools, and workers cannot silently report different meanings of `ok` or `applied`.

### 08 — Separate telemetry SDK setup from product telemetry, and centralize configuration honestly

**Decision.** Move generic OpenTelemetry SDK registration and OTLP transport to `platform/telemetry`; keep the RIMORA SQLite span store, attribute/cost processors, product read models, cost policy, and audit queries in `features/telemetry` or `features/audit`. Add a real structured logger and typed environment boundary, but do not merely relocate environment reads or hide them from ratchets.

**Evidence.** [features/telemetry/infrastructure/provider.ts](../../src/features/telemetry/infrastructure/provider.ts) imports `@/db`, `@/db/schema`, and `@/lib/otel/processors`. [src/lib/otel/processors.ts](../../src/lib/otel/processors.ts) imports the SDLC cost estimator. [instrumentation.ts](../../src/instrumentation.ts) dynamically loads the feature provider. A static scan found `process.env` in 103 source/script files (287 references), while configuration comments in [trace-spans.ts](../../src/platform/config/trace-spans.ts) and [vfs.ts](../../src/platform/config/vfs.ts) explicitly describe ratchet exclusions.

**Reasoning.** SDK setup is technical infrastructure; pricing policy and workspace audit queries are product behavior. A platform module that imports the SDLC estimator or legacy DB barrel will remain coupled even after the folder move. Likewise, an `env.ts` file is useful only if it provides typed definitions and validation rather than becoming a cosmetic relocation.

**Concrete changes.**

- `platform/telemetry/provider.ts`: single-provider registration and SDK lifecycle.
- `platform/telemetry/exporters/`: generic OTLP transport behind ports; the RIMORA SQLite span store remains feature telemetry infrastructure.
- `platform/telemetry/instrumentation.ts`: Node-only startup registration.
- `features/telemetry`: RIMORA span storage, attribute/cost processors, product span read models, cost summaries, and cockpit projections; inject pricing and persistence ports.
- `platform/logging/logger.ts`: structured logs with redaction and trace correlation; migrate the current 142 `console.*` calls incrementally rather than creating another global logging god module.
- `platform/config/env.ts`: typed environment definitions and validation. Domain config modules may retain defaults and feature-specific parsing, but all reads should have an explicit owner. Preserve documented per-call flag behavior instead of silently caching every value at startup.
- Move runtime-required `@opentelemetry/sdk-trace-base` and `@opentelemetry/sdk-trace-node` from `devDependencies` to `dependencies` in [package.json](../../package.json), and test a production image with telemetry enabled.

**Acceptance criterion.** No platform telemetry module imports feature or legacy business modules; environment rules are measurable; the production dependency image can start with telemetry enabled.

### 09 — Keep persistence technical, but fix invariants in the same migration

**Decision.** Retain `platform/db/schema/index.ts` as the canonical Drizzle barrel during migration, while introducing feature-owned repository ports and moving generic DB helpers into `platform/db`. Move product seed/backfill logic out of platform code and into the owning feature/composition layer.

**Evidence.** [src/db/index.ts](../../src/db/index.ts), [src/db/schema.ts](../../src/db/schema.ts), and [src/db/seed.ts](../../src/db/seed.ts) are compatibility forwarders, but 256 source references still use `@/db` in various forms. [platform/db/seed](../../src/platform/db/seed) contains product seed/backfill modules with baselined imports from `src/lib`. [projects.ts](../../src/platform/db/schema/projects.ts) has no active project-code unique index, and [creation.ts](../../src/features/projects/application/creation.ts) passes `deliveryMode` into a project insert even though the project table has no corresponding column.

**Reasoning.** A canonical schema barrel is useful for Drizzle and migrations; it does not excuse application code from depending directly on persistence. Also, reorganization cannot repair a missing column, a non-atomic uniqueness check, or a partial transaction. Those are correctness work and must be tested independently of the move.

**Concrete changes.**

- `platform/db/client.ts`: connection/client lifecycle only.
- `platform/db/migrate.ts`: migration runner and startup migration policy.
- `platform/db/schema/`: canonical table modules and FK-safe barrel; keep the existing migration-compatible path during transition.
- `platform/db/process-lock.ts` and retry helpers: generic persistence infrastructure, with bounded acquisition rather than an unbounded queue.
- Feature `infrastructure/*`: Drizzle repositories implementing application ports.
- Product seed/backfill modules: owning feature infrastructure or an explicit composition root, not a platform module importing feature/lib logic.
- Resolve the project `deliveryMode` contract deliberately: add a migration/field if the choice must be durable, or remove it from the project insert and document that it is queue-only.
- Add a partial unique index for normalized active project codes, reconcile existing duplicates, and cover creation/restoration races.
- Keep phase/status reads and compare-and-set writes inside the appropriate transaction; decide explicitly whether a status request and its audit activity must commit atomically.

**Acceptance criterion.** Application/domain code has no Drizzle imports; migrations and scratch-database tests cover the new constraints, queue-disabled/failure behavior, and concurrent writes.

### 10 — Make workers thin composition roots and update their packaging

**Decision.** The proposed `src/workers` area is worthwhile only if it invokes the same application use cases as the web app and contains process lifecycle/wiring—not copied business logic.

**Evidence.** [scripts/workers.mjs](../../scripts/workers.mjs) supervises meeting, SDLC, and project-delegation child processes, while the individual worker scripts import legacy `@/lib` modules. The custom loader in [rimora-mcp-loader.mjs](../../scripts/rimora-mcp-loader.mjs) and the production copy list in [Dockerfile](../../Dockerfile) are part of the runtime contract.

**Reasoning.** A worker is another delivery adapter. If it imports a different project delegation or meeting implementation, the architecture will have two sources of truth. Moving worker files into `src` without updating Node loader, package scripts, Docker copies, and Compose commands can break the production image even when the Next.js build passes.

**Concrete changes.**

- `workers/supervisor.ts`: process lifecycle, bounded restart backoff, signals, and draining.
- `workers/meetings`, `workers/delegation`, `workers/delivery`: thin entrypoints that wire infrastructure to the same feature application services used by HTTP/server actions.
- Keep Node-only DB/provider initialization out of Edge runtime paths; retain the Node runtime guard in instrumentation.
- Update `package.json` scripts, `Dockerfile`, `compose.yaml`, and loader documentation together. The current image does not copy the durable worker scripts and Compose has no Node durable-worker services; include those packaging decisions explicitly. Test one-shot, watch, and supervisor-draining modes in the production image.

**Acceptance criterion.** Worker entrypoints contain no feature business rules, and a production-image smoke test starts each enabled worker with the expected environment and database connection.

### 11 — Migrate in vertical slices behind compatibility forwarders

**Decision.** Do not perform a single mass move. Use one bounded context at a time: extract the application port, move the adapter, update ingress, run contract tests, then remove the old forwarder and baseline entry.

**Evidence.** There are 910 source files and hundreds of legacy imports. The existing `@/db` forwarders show that compatibility is already an accepted transition mechanism; deleting them before callers move would be risky, while keeping them forever would preserve the problem.

**Reasoning.** The safest architecture migration is not the one with the fewest changed paths; it is the one with the smallest reversible behavioral change at each step. A vertical slice proves the target pattern on a real use case before it is repeated across the repository.

**Recommended sequence.**

1. Stabilize the local verification baseline and fix the P1 chat authorization issue.
2. Extract chat as a complete vertical slice, including scoped repositories, application use case, thin API, and UI contracts.
3. Extract projects/delegation/delivery, including schema and transaction fixes.
4. Extract tooling/AI/telemetry/platform modules with injected ports and production packaging checks.
5. Clean up shared DTOs, generic UI, large components, compatibility forwarders, and legacy baselines.
6. Move worker entrypoints and verify runtime packaging.

**Acceptance criterion.** Every slice has a before/after dependency report, contract tests, and a removed—not merely renamed—legacy edge. No slice changes several unrelated subsystems at once.

### 12 — Verify the architecture with executable contracts and canonical documentation

**Decision.** Restore or deliberately reconcile the missing test/documentation references, then use local Node/vanilla JavaScript tests for architecture and route contracts. Do not add GitHub Actions as a prerequisite; the earlier reviews explicitly record that Actions are intentionally disabled for this account.

**Evidence.** This checkout has no `tests/` directory and lacks `README.md`, `docs/AI_CONTEXT.md`, `docs/adr/`, `docs/testing/tier1-3-verification.md`, and `docs/architecture/langchain-and-delegation-loops.md`, although the earlier reviews and package scripts refer to them. The current review document does not restore those paths. No full suite was run here.

**Reasoning.** Architecture rules need executable evidence, and a documentation-only review cannot substitute for the canonical README/ADR/testing paths expected by the repository. At the same time, the absence of a GitHub workflow is not itself a finding under the stated product constraints.

**Concrete verification plan.**

- Restore the canonical documentation or update tests/comments to the intentionally chosen tracked paths; write a short ADR for the target layers and migration mapping.
- Add dependency-cruiser/ESLint tests for every tier, cycle checks, route-contract checks, and tests that fail on new legacy imports.
- Unit-test pure domain/application rules with injected ports; use scratch SQLite databases for repository and migration integration tests; add HTTP contract tests for malformed bodies, auth responses, and execution outcomes.
- Add focused browser journeys for critical flows such as the tools console and staff/employee chat when a browser harness is available. Playwright and Python suites remain appropriate for the areas they cover, not a substitute for local Node evidence.
- When dependencies and the canonical tests are available, run `npm ci`, `npm run check`, and `npm test`; run build/Playwright/Python checks relevant to the changed runtime. Record actual results rather than inferring them from source inspection.

**Acceptance criterion.** The architecture suite can read all referenced files, the local gates are reproducible, and each migration slice has concrete passing evidence.

## Priority findings that must travel with the restructuring

A cleaner folder tree is not a fix for the active correctness and security findings. The following items should be handled as explicit gates in the relevant slices, using the earlier reviews as the detailed baseline.

| Priority | Finding and current evidence | Required disposition |
| --- | --- | --- |
| **P1** | **Staff/employee chat boundary.** [src/lib/chat-sessions.ts](../../src/lib/chat-sessions.ts) performs key-based staff lookups/mutations, while [employee chat sessions](../../src/features/employee/infrastructure/chat-sessions.ts) already refuses another principal. | Scope staff list/get/mutations to staff owner/bot and `employeeAccountId IS NULL` (including demo/null-owner listing); return 404 on mismatch. Add cross-principal GET, POST, rename, archive, and steer tests before or with the chat extraction. |
| **P1** | **CEO tools URL mismatch.** [ToolsLauncher.tsx](../../src/components/office/ToolsLauncher.tsx) posts to `/api/tools/run`; the handler is [POST `/api/tools`](../../src/app/api/tools/route.ts). | Change the browser URL to `/api/tools` and add a dependency-free route-contract test plus a critical journey. |
| **P1, conditional** | **CLI and real sandbox execution confinement.** The peer review identifies lexical argv checks and container controls as insufficient per-run filesystem/UID/network isolation when powerful tools are enabled. | Keep the capabilities default-off until OS-level per-run isolation and intermediate-symlink/sequential-tool tests are in place. Do not treat folder restructuring or approval checks as confinement. |
| **P1, conditional** | **Legacy remote execution outcome semantics.** The peer review found that failed legacy jobs can be represented as `applied`/HTTP success when that default-off path is enabled. | Distinguish request acceptance from execution success; test failed and succeeded results before enabling the path. |
| **P2, conditional** | **Sandbox route outcome semantics.** The peer review found that failed, cancelled, or timed-out worker results can be returned with transport-level `ok: true`. | Document transport success separately from execution success or return an explicit outcome; add failed/cancelled/timed-out/succeeded route tests. |
| **P1 foundation** | **Missing canonical test/docs references.** The current checkout lacks `tests/` and several paths cited by the earlier reviews. | Restore the canonical files or deliberately update the references; do not claim the historical architecture suite passes. |
| **P2** | **Project persistence and uniqueness.** `deliveryMode` is passed to an insert without a project column; active code uniqueness is only an application precheck. | Add/decide the durable field contract and add a partial unique index with migration, duplicate reconciliation, and concurrency tests. |
| **P2** | **Employee/session and HTTP hardening.** Password rotation does not revoke other sessions; presence uses header-only body limiting plus `req.json()`; the proxy can redirect protected API requests to HTML; the tools route does not guard a top-level `null` body; employee chat storage is browser-global rather than account-scoped. | Fix these in their owning feature slices. Reuse the streamed bounded reader in [request-body.ts](../../src/lib/request-body.ts), return JSON 401 for APIs, validate the complete JSON shape, revoke sessions deliberately, and scope browser storage by employee account. |
| **P2** | **Reliability and observability.** Outbound provider/tool responses are buffered before truncation; the shared write queue has no acquisition timeout; employee mutation limits are process-local; logging remains largely unstructured; runtime OTel SDK packages are dev-only. | Add streamed cumulative byte limits and deadlines through EOF, bounded queue acquisition with deterministic tests, durable limits where required, structured redacted logging, and production dependency/image verification. |
| **P2/P3** | **Maintenance debt.** Large components/files, large avatar GLBs, caret Drizzle RC ranges, missing 404/crash-log cleanup, demo-mode probe visibility, Python suite locality, and Node/editor configuration remain useful cleanup. | Schedule these independently of the folder migration. Do not let a ratchet ceiling or an unrelated cleanup obscure the P1/P2 gates. |

The historical RASQ observations are not a request to build another external adapter. Their useful lesson is architectural and correctness-related: malformed or incomplete evidence must not become a passing verdict, and retrieval/ingestion boundaries must preserve provenance and completeness.

## Definition of done for the architecture migration

The target is achieved when all of the following are true, not merely when the directories exist:

- [ ] `app` and route handlers contain delivery concerns only; no direct Drizzle, provider, prompt, or tool-loop orchestration.
- [ ] Every feature has an explicit owner and, where it has business logic, pure domain/application layers with injected ports.
- [ ] `shared`, domain, and application dependency rules are enforced as errors; `platform` cannot import feature/legacy business code.
- [ ] UI does not import infrastructure/platform/database code, and generic UI does not import feature DTO barrels.
- [ ] `src/lib` and `@/db` compatibility paths are shrinking on a tracked schedule; no new legacy edges are accepted.
- [ ] AI provider mechanics, product tooling, prompts, retrieval, telemetry, configuration, and logging have separate, explicit responsibilities.
- [ ] Workers invoke the same use cases as the web app and their Node/Docker packaging is verified.
- [ ] Chat principal isolation, tools route contract, project persistence/uniqueness, bounded HTTP parsing, and execution-result semantics have focused tests.
- [ ] Canonical documentation exists or references have been deliberately reconciled; local checks have actual recorded results.
- [ ] Legacy baseline counts and large-file ceilings decrease as code is extracted.

**Final recommendation:** approve the proposed target shape with the ownership corrections above, but approve the migration as a sequence of tested vertical slices—not as a one-time restructuring. The first production-quality slice should be chat because it combines a large route, legacy global access, a real principal-boundary risk, and a clear application/port seam.
