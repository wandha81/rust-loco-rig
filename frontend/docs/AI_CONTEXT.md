# AI_CONTEXT — fast orientation for the next change request

Purpose: give an agent/engineer enough precise context to plan a change in **minutes of reading,
not mega-file archaeology**. Standing guardrails are in [AGENTS.md](../AGENTS.md); this file is the
map. History lives in the [slice ledger](../docs/change-requests/20261224T000000Z-clean-code-architecture-migration-ledger.md)
(rows, not prose) and the [CR](../docs/change-requests/20261224T000000Z-clean-code-architecture-migration.md)
(search by heading only — §4.1 bullets are per-slice evidence paragraphs, each thousands of words).

## 0. Read-routing (task → minimal reading)

| Task | Read (in order) | Skip |
| --- | --- | --- |
| Any code change | `AGENTS.md`, this file §1–§2, gates in §5 | CR §4.1, reviews |
| Touches a feature's internals | ledger §3 homes for that feature + `grep` recipes §6 | target doc wholesale |
| Needs a product capability in platform/tooling | §3 hot homes (ports), ledger slice rows of that WP | final review wholesale |
| Planning follow-up work | [next-implementation backlog](./reviews/2026-12-25-next-implementation-backlog.md) | CR §9 (backlog supersedes) |
| Why is X homed at Y? | ledger §2 row for the slice (search slice id) | CR paragraph for that slice |
| New feature/seam design | This file §2–§4 + target doc §3 (feature contract) by heading | ADR body |

## 1. Frozen state (one screen)

- `lint:arch` = **0 warnings / 0 errors**; `legacy-edges.json` all `{}`; `legacy-sizes.mjs` both maps `{}`.
- ESLint budgets: 400 lines `src/**`, 300 `components/**` + `features/*/ui/**`, 300 `scripts/**`,
  250 `platform/db/schema/**`, 80 lines per function in `features/*/server/**` + `app/**/route.ts`.
- `src/lib`, `src/db`, `@/db*`, `@/lib/*`, `platform/db/seed/index.ts`, `platform/db/bootstrap.ts`: deleted, guard-pinned.
- Route surface frozen (74 route/page files; URLs/params/contracts unchanged across the whole migration).

## 2. Layer & dependency graph

```mermaid
flowchart TB
    subgraph DELIVERY["delivery (thin)"]
        APP["src/app pages + routes"]
        WORK["src/workers entrypoints"]
        SERVER["features/*/server<br/>ingress + narrow seams"]
    end
    subgraph APP_LAYER["application"]
        UC["features/*/application use cases"]
        PORTS["injected ports<br/>ToolExecutionServices · platform/ai/contracts"]
    end
    subgraph DOMAIN["pure"]
        DOM["features/*/domain rules + DTOs"]
        SH["src/shared contracts (16)"]
    end
    subgraph INFRA["infrastructure (server-only)"]
        INF["features/*/infrastructure<br/>Drizzle repositories + adapters"]
    end
    subgraph PLAT["src/platform (generic only)"]
        PDB["db: client · schema · seed/core"]
        PAI["ai: gateway · transport · ports · span-context"]
        PAUTH["auth · http · config · telemetry/provider"]
    end
    APP --> SERVER
    WORK --> SERVER
    SERVER --> UC
    SERVER --> INF
    UC --> DOM
    UC --> SH
    UC -.->|ports| INF
    INF --> PDB
    INF --> PAI
    INF --> PAUTH
    DOM --> SH
    UI["features/*/ui · components/ui"] -. "barrel types + ui leaves + server actions only" .-> SERVER
    UI --> DOM
```

Rules that produce this graph are machine-checked in `.dependency-cruiser.cjs`
(`shared-pure`, `domain-pure`, `application-ports-only`, `business-no-node/framework`,
`platform-not-up`, `features-not-up`, `feature-isolation`, `ui-no-infrastructure`,
`ai-public-use-cases`, `db-boundary`, `no-circular`, `unresolved`). Full rule table: AGENTS.md §2.

## 3. Hot homes (the 90% paths — full index in ledger §3)

| Need | Go to |
| --- | --- |
| Provider call (text/tool) | `src/platform/ai/gateway.ts` (`callProviderTurn`); product binding `src/ai/model/product-composition.ts` via facade `src/ai/model/gateway.ts`; ports in `platform/ai/contracts.ts` |
| LangChain chat model adapter | `src/platform/ai/provider-model.ts` — `callProviderTurn` is a **required injected dep** (7d); never import the facade from platform |
| Trace span ALS store | `src/platform/ai/span-context.ts` (single instance; 7c) |
| Redaction / preview masks | `src/shared/redaction.ts` (7a) |
| Rank/hierarchy, SDLC phases, model/priority/tooling vocab | `src/shared/{rank,sdlc,model,priority,tooling}.ts` |
| DB client / schema | `@/platform/db/client`, `@/platform/db/schema/index` (schema files per table under `schema/`) |
| Migrations + clean-mode gate | `src/platform/db/seed/core.ts` (`ensureMigrations`, `isCleanEnterpriseMode`, `DAY`) — the only platform seed file left |
| Any seed/backfill | feature homes: knowledge-seed, projects lifecycle/sprint-seed, finance seed, workspace demo-seed/department-backfill/seed-memo (ledger §3.3 table) |
| Boot sequence | `instrumentation.ts` → `workspace/server/bootstrap.ts` → `workspace/infrastructure/bootstrap.ts` |
| Clean-start memo reset | `workspace/server/seed-actions.ts` → `workspace/infrastructure/seed-memo.ts` |
| Tool execution ports | `ToolExecutionServices` in `src/ai/tools/contracts`; bindings `features/tooling/infrastructure/service-bindings.ts` fed by per-feature `server/tool-actions.ts` |
| Shared constants that caused cycles historically | promoted leaves: `shared/sdlc.ts`, `shared/rank.ts`, `platform/config/delegation-flags.ts` — check before adding a cross-feature constant anywhere else |

## 4. Seam pattern (how cross-feature calls are allowed to happen)

```mermaid
sequenceDiagram
    participant A as Feature A infrastructure
    participant S as Feature B server/*actions.ts seam
    participant B as Feature B infrastructure
    participant P as port/DTO (barrel type-only)
    A->>S: call use-case entry (narrow, one family)
    S->>B: delegate to implementation
    B-->>A: result via barrel-exported DTO types
    Note over A,S: never import B/infrastructure directly;<br/>never widen the seam to multiple families
```

Sanctioned cross-feature paths: owner **barrel** (application/domain surface only), **`ui/` leaves**,
**`server/*actions.ts`**. Barrel re-exporting server-only infrastructure poisons client bundles and
closes cycles — proven three times (6g, 6j, 6l). When a seam seems to need a second family, split it
(precedent: `delivery/server/{gate,harness,version,report,phase-report}-actions.ts`, 6r/6s).

## 5. Slice workflow (the loop every change follows)

```mermaid
flowchart LR
    subgraph design["design"]
        R1["read AGENTS + relevant ledger rows"]
        R2["write CR slice: owner, scope,<br/>exit evidence, invariants touched"]
    end
    subgraph impl["implement"]
        I1["smallest reversible slice<br/>git mv + codemod, behaviour preserved"]
        I2["guard test for any retirement"]
    end
    subgraph gate["prove"]
        G1["typecheck · lint · lint:arch · test · build"]
        G2{"0 warnings, ratchets still zero?"}
    end
    subgraph record["record"]
        C1["commit pair: slice + CR/ledger record"]
        C2["push session branch · PR body update · verify"]
    end
    R1 --> R2 --> I1 --> I2 --> G1 --> G2
    G2 -- No --> I1
    G2 -- Yes --> C1 --> C2
```

## 6. Search recipes (copy-paste)

```bash
# Who consumes X? (before moving/deleting anything)
grep -rn "from \"@/features/<owner>\"" src | grep -v "features/<owner>/"
grep -rn "ensureSeed\|callProviderTurn\|<symbol>" src tests

# Where does Y live now? / was it retired?
grep -n "slice <id>" docs/change-requests/*ledger.md
git log --oneline --all -- <path>            # history of a path (incl. renames: --follow)
git log --oneline --diff-filter=D --summary | grep <name>   # find the deleting slice

# Baseline/ratchet state
cat scripts/architecture/legacy-edges.json scripts/architecture/legacy-sizes.mjs
npm run lint:arch

# A feature's public surface (barrel) — the only cross-feature import most code needs
sed -n '1,80p' src/features/<feature>/index.ts
```

## 7. Anti-patterns (learned the expensive way — do not repeat)

| Trap | What happened | Do instead |
| --- | --- | --- |
| Wide seam / barrel re-export of infra | 511 arch errors (4c); client-bundle poison (6g/6j/6l) | Narrow per-family `server/*actions.ts`; barrels stay application/domain |
| Moving product data into `shared` to satisfy layers | would re-create the types hub | Inject via port or move the *policy* to the owning feature (7a–7f pattern) |
| Platform importing the `src/ai` facade for behaviour | silently dropped telemetry/context binding (pre-7d hazard) | Inject the bound fn (`callProviderTurn` pattern, 7d) |
| Duplicate ALS/context stores after a move | split-brain tracing | Move the singleton wholesale; delete the old copy same-slice (7c) |
| Raising a ceiling "temporarily" | ratchet becomes permanent | Extract verbatim (factory/hook/section/leaf) and keep budgets final |
| Namespace/relative import misses in codemods | unresolved-import errors | After any codemod: `grep -rn "@/lib\|@/db" src` + typecheck (never skip) |
| Reading the CR narrative for orientation | ~130k tokens, low signal | Ledger rows + this file (§0 routing) |

## 8. Doc map

| Doc | Use for |
| --- | --- |
| [AGENTS.md](../AGENTS.md) | Guardrails + slice protocol (always first) |
| This file | Layer map, hot homes, seam pattern, search recipes |
| [Slice ledger](../docs/change-requests/20261224T000000Z-clean-code-architecture-migration-ledger.md) | Per-slice index (111 commits) + canonical homes §3 + final gates §4 + dispositions §5 |
| [CR-20261224T000000Z](../docs/change-requests/20261224T000000Z-clean-code-architecture-migration.md) | Original plan + per-slice narrative evidence (grep by heading/slice id) |
| [ADR](../docs/adr/2026-12-24-clean-code-architecture-target.md) · [Target structure](./target-file-structure.md) | Approved destination; per-area ownership (§5.x, §9 tables) |
| [Final review](./reviews/2026-12-24-final-review.md) + [backlog](./reviews/2026-12-25-next-implementation-backlog.md) | Why the target looks like this; what to build next |
| [ADR-2026-12-25-01](./../adr/2026-12-25-next-implementation-architecture.md) · [CR-20261225T000000Z](./../change-requests/20261225T000000Z-next-implementation-hardening.md) | The **next** programme (N0–N5 hardening): decisions, gates, slice requirements — read by WP heading only |
| [arena-implementation-prompt-hardening.md](./arena-implementation-prompt-hardening.md) | Paste-ready Arena prompt for implementing the N0–N5 programme in a fresh session |
| `arena-implementation-prompt.md` (same dir) | Historical session prompt for the completed migration — superseded by AGENTS.md for new work |
