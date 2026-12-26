# ADR-2026-12-24-01: RIMORA Clean Code Architecture target

**Status:** Approved

**Date:** 2026-12-24

**Branch:** `arena/530b8e41-rimora`

**Change request:** [20261224T000000Z-clean-code-architecture-migration](../change-requests/20261224T000000Z-clean-code-architecture-migration.md)

**Target inventory:** [target-file-structure.md](../architecture/target-file-structure.md)

## 1. Context and problem

RIMORA already has useful feature slices, server-only modules, application ports, and platform adapters. The reviewed source inventory also contains a large legacy global layer: 910 files under `src`, including 346 feature files and 237 `src/lib` files, plus 32 route handlers and 42 pages. The architecture baseline records 187 legacy edges and 60 file-size ceilings.

The current structure makes it difficult to answer a simple question: which bounded context owns a use case? Next.js handlers, workers, global types, tooling, audit, and telemetry can all reach the same legacy modules directly. A folder rename without changing those dependencies would preserve the coupling and increase regression risk.

This ADR records the target dependency architecture. It does not certify runtime behavior or authorize a repository-wide rewrite. The reviewed checkout had no `node_modules` or `tests/` directory, so the evidence is static.

## 2. Decision

Adopt a bounded-context Clean Code Architecture and migrate incrementally through tested vertical slices.

The target layers are:

- `app`: thin Next.js delivery and composition only.
- `features/<bounded-context>`: business capability ownership across domain, application, infrastructure, server, and UI layers.
- `platform`: generic technical infrastructure only.
- `shared`: pure contracts genuinely shared across bounded contexts.
- `components`: generic UI primitives and presentational layout only.
- `workers`: Node process composition roots that invoke the same application use cases as HTTP and server actions.
- `src/lib` and `src/db`: temporary compatibility paths that must shrink to zero after callers migrate.

Do not perform a mass rename. Each slice must extract a port or use case, move an adapter, update ingress, run focused contract tests, and remove only the legacy edges made obsolete by that slice.

## 3. Reasoning

1. **Existing feature slices are valuable.** Preserve their useful domain/application/infrastructure/server boundaries instead of replacing them with a new global hierarchy.
2. **Business ownership reduces hidden coupling.** Chat sessions belong to chat, employee account binding belongs to employee, project aggregates belong to projects, and delegation orchestration belongs to delegation. A global `types.ts` or `lib` hub obscures those owners.
3. **Delivery adapters should be thin.** Pages, route handlers, proxy entrypoints, server actions, and workers should compose use cases and adapters rather than implementing provider, prompt, database, or tool-loop business logic.
4. **Platform must remain technically independent.** Platform modules may use `shared` and other platform modules, but must not import feature business code, `app`, `components`, `src/ai`, or `src/lib`. Cross-layer callbacks are pure ports defined in `shared` or in the consuming platform contract and implemented by feature adapters.
5. **Shared code must remain pure.** Feature-specific DTOs stay with their owning feature. Only genuinely universal, framework-independent contracts belong in `shared`.
6. **Vertical slices provide reversible evidence.** A real chat slice proves the pattern before projects, AI/tooling, UI, or workers are migrated. Temporary forwarders protect callers during that transition.
7. **Architecture rules must be executable.** New violations are errors. Legacy baselines and size ceilings may be reduced as edges are removed, but must never be expanded to make a migration pass.
8. **Correctness is not a folder move.** Chat principal isolation, route contracts, project persistence/uniqueness, bounded HTTP parsing, and execution-result semantics require explicit tests in their owning slices.

## 4. Target boundaries

| Layer | Responsibility | Allowed dependencies | Forbidden shortcuts |
| --- | --- | --- | --- |
| `app` | Next.js pages, API routes, proxy, and delivery composition | Feature public APIs, explicitly supplied server actions, platform HTTP adapters, page view models | Drizzle, provider calls, prompt construction, or tool-loop orchestration in route handlers |
| Feature `domain` | Pure entities, invariants, policies, and domain DTOs | Own domain and pure `shared` contracts | Next, React, Node built-ins, Drizzle, libSQL, or infrastructure |
| Feature `application` | Use cases, application DTOs, and ports | Own domain, pure `shared` contracts, injected ports | Infrastructure, framework adapters, or direct cross-feature internals |
| Feature `infrastructure` | Drizzle, HTTP, filesystem, provider, and other server adapters | Application ports and platform adapters | Business rules duplicated from another feature or legacy `src/lib` |
| Feature `server` | Next.js actions, loaders, and ingress composition | Application use cases and explicit infrastructure wiring | Transport code containing business policy |
| Feature `ui` | Feature-specific React components and browser adapters | Feature contracts, generic UI primitives, browser-only adapters | Infrastructure, platform, `@/db`, or server-only imports |
| `platform` | Generic DB, HTTP, AI, auth, config, logging, and telemetry infrastructure | `shared` and other platform modules | Imports from features, app, components, `src/ai`, or `src/lib` |
| `shared` | Pure cross-feature contracts | Other `shared` modules only | Feature DTO barrels, framework imports, or infrastructure |
| `components` | Generic design-system primitives and presentational layout | Generic UI contracts and layout composition | Feature-specific panels, agent metadata, or business DTOs |
| `workers` | Process lifecycle and composition roots | Feature public application APIs and explicit infrastructure wiring | A second implementation of web use cases or legacy `src/lib` imports |

A folder is created only when it contains a real responsibility. Feature `index.ts` files are narrow public APIs, not re-export hubs.

## 5. Architecture visualization

```mermaid
flowchart LR
  Browser["Browser and API clients"] --> App["Next.js delivery: pages, routes, proxy"]
  App --> UI["Feature UI"]
  UI --> Shared
  App --> Server["Feature server adapters"]
  Server --> UseCase["Application use cases"]
  UseCase --> Domain["Domain rules"]
  UseCase --> Shared["shared: pure contracts"]
  UseCase --> Ports["Injected ports"]
  Server --> Infra["Feature infrastructure adapters"]
  Infra -.-> Ports
  Infra --> Platform["Platform: DB, HTTP, AI, telemetry"]
  Platform --> Shared
  Platform --> DB[("SQLite / libSQL")]
  Workers["Node workers"] --> Server
  Workers --> Infra
```

The diagram shows allowed dependency flow. In particular, platform does not depend upward on feature application or infrastructure, and feature UI does not depend on server infrastructure.

## 6. Migration visualization

```mermaid
flowchart TD
  S0["Slice 0: approval, inventory, baselines"] --> S1["Slice 1: chat vertical slice"]
  S1 --> S2["Slice 2: projects, delegation, delivery"]
  S2 --> S3["Slice 3: AI, tooling, telemetry, platform"]
  S3 --> S4["Slice 4: UI and shared contracts"]
  S4 --> S5["Slice 5: workers and runtime packaging"]
  S5 --> S6["Slice 6: retire compatibility paths"]
```

Each transition requires the preceding slice's acceptance evidence. A later slice must not be started merely because directories have been moved.

## 7. Scope and non-goals

### In scope

- Target ownership and dependency rules for the existing `app`, `components`, `features`, `platform`, `shared`, and `workers` areas.
- Incremental migration through the slices in the target document and change request.
- Temporary compatibility forwarders with an owner and removal condition.
- Focused tests, local Node evidence, and architecture ratchet reduction.

### Non-goals

- No big-bang repository rewrite and no change to existing route URLs or feature names without a separate contract review.
- No application implementation is included in this ADR or in the documentation-only change that introduces it.
- No GitHub Actions workflow or Actions prerequisite; local Node/vanilla JavaScript evidence remains acceptable.
- No further external RASQ integration. The future native Agentic Test Management direction retains only fail-closed evidence, provenance, completeness, and unknown-status lessons.
- No assumption that conditional CLI, sandbox, sidecar, or legacy remote-execution capabilities are safe to enable. Their security gates remain separate and default-off until explicitly approved.

## 8. Consequences

### Positive consequences

- Clear ownership for business capabilities and fewer hidden legacy dependencies.
- Thin, testable Next.js and worker adapters.
- Independent platform infrastructure and pure shared contracts.
- Smaller, reversible migrations with measurable architecture improvements.

### Costs and risks

- Temporary forwarders and dual import paths increase short-term maintenance work.
- Some modules must be split rather than moved because they mix provider mechanics, product policy, persistence, and presentation.
- Schema and correctness fixes require migrations and concurrency tests; they cannot be solved by relocation.
- The target inventory contains proposed extraction files. Slice 0 must produce a source-by-source inventory before any move.

## 9. Approval gates

This ADR becomes accepted only after manual review records decisions for:

1. Whether `features/delivery` is a bounded context or its modules are split between projects and delegation.
2. Whether cross-feature staff-page view models belong in `app/(staff)/page-contracts.ts` or are split into feature-owned props.
3. The generic `platform/auth` versus product identity/employee/workspace split.
4. The ownership of RIMORA product tool operations versus generic tool transport and orchestration.
5. Worker entrypoint compatibility with the Node loader, Dockerfile, package scripts, and Compose.
6. The temporary compatibility forwarders permitted in each slice.

The chat principal-isolation issue and the CEO tools route-contract mismatch must be dispositioned before chat is used as the reference implementation slice.

## 10. References

- [Detailed target file structure](../architecture/target-file-structure.md)
- [Final architecture review](../reviews/2026-12-24-final-review.md)
- [Implementation change request](../change-requests/20261224T000000Z-clean-code-architecture-migration.md)
- [Reusable Arena implementation prompt](../architecture/arena-implementation-prompt.md)
