# CR-20261224T000000Z slice ledger: clean-code architecture migration

**Status:** Complete (2026-12-25) — all work packages WP0–WP7 finished; both legacy ratchets (dependency edges and file-size ceilings) at zero.

**Companion to:** [20261224T000000Z-clean-code-architecture-migration.md](./20261224T000000Z-clean-code-architecture-migration.md) (the CR narrative record), [ADR-2026-12-24-01](../adr/2026-12-24-clean-code-architecture-target.md), [target-file-structure.md](../architecture/target-file-structure.md).

## 0. How to read the documentation set

| Document | Role |
| --- | --- |
| The CR (§4.1 checklist) | Living narrative record: per-slice paragraphs written at slice time, with exit evidence. Historical; sentences are append-only. |
| [AGENTS.md](../../AGENTS.md) · [README.md](../../README.md) · [docs/AI_CONTEXT.md](../AI_CONTEXT.md) | Pre-merge documentation package (2026-12-25): agent guardrails + frozen invariants, repository overview, token-efficient context map. The [next-implementation backlog](../reviews/2026-12-25-next-implementation-backlog.md) derives follow-up work from the final review. |
| **This ledger** | Structured index: status at a glance, one row per slice (commit, scope, tests, ratchet effect), canonical-homes index, final gate results, and the disposition registers that close the CR's remaining unchecked items. |
| The ADR + target structure | The approved destination record. Unchanged by implementation. |

Maintenance rule: ledger rows are append-only and are transcribed from git commit subjects plus CR-recorded test/ratchet numbers; do not edit a row's numbers after the fact — add a correction row instead. New architecture work after this programme belongs in a new CR, not in this ledger.

## 1. Status at a glance

| WP | Status | Slices | Implementation commits | Tests at WP close | Legacy edges at WP close | Headline outcome |
| --- | --- | --- | --- | --- | --- | --- |
| WP0 Approval & baseline | Complete 2026-12-24 | — | ADR/CR/target docs | 0 (no tree) | 187 (baseline created) | Inventory + frozen baseline (187 edges, 60 size ceilings) |
| WP1 Chat vertical slice | Complete 2026-12-24 | 1 | `55ac18a` | 28 | 183 | Pure chat domain, principal-scoped persistence (404 on mismatch), thin routes |
| WP2 Projects/delegation/delivery | Complete 2026-12-24 | 1 | `7ec8ffd` | 54 | 183 | Durable `deliveryMode`, active-code uniqueness, CAS phase writes; `features/delivery` seeded |
| WP3 AI/tooling/telemetry/platform | Complete 2026-12-24 | 3a–3n (14) | `bfeca4a`…`4bd4c52` | 116 | 177 | Telemetry split; platform/ai transport behind ports; all `rimora.*` tool operations feature-owned behind `ToolExecutionServices` ports; streamed bounded reads |
| WP4 UI & shared contracts | Complete 2026-12-24 | 4a–4bb (54) + closeout `8d1d36f` | `9ce0f76`…`a91bbc5` | 173 | 173 | `components/` generic-only; every feature component in its owning `ui/` tree; `lib/types.ts` distributed and deleted (4q); all named oversized components extracted (4bb) |
| WP5 Workers & packaging | Complete 2026-12-24 | 5a (1) | `bb3660e` | 186 | 173 | Worker composition roots in `src/workers`; packaging contract pinned (image build not run — see §6) |
| WP6 Retire compatibility | Complete 2026-12-24 | 6a–6ah (34) | `ccf6a5b`…`096c87e` | 220 | 10 | `src/lib` deleted (6t), `src/db` deleted (6u), **size ceilings zero (6ah)** |
| WP7 Legacy edge burn-down | Complete 2026-12-25 | 7a–7f (6) + docs closeout | `7e1a660`…`1dc8e25` | 226 | **0** | **Legacy baseline completely empty**; seed policy feature-owned (7e/7f) |
| Closeout | Complete 2026-12-25 | — | this ledger + CR tick-off | 226 + closeout guard | 0 | §6/§10 disposition register (§5 below) |

Ratchet definitions: *legacy edges* = warnings permitted by `scripts/architecture/legacy-edges.json`; *size ceilings* = entries in `scripts/architecture/legacy-sizes.mjs`. Both ratchets only ever shrink (documented temporary retargets during WP6 moves retired within the programme). At closeout both files hold zero entries and `npm run lint:arch` reports **0 warnings / 0 errors**, so any new baselined-rule violation fails the gate.

## 2. Slice ledger

Columns: **Slice** · **Commit** · **Scope** (condensed from the commit subject; full evidence in the CR §4.1 entry of the same slice) · **Tests** (suite pass count recorded at slice landing) · **Edges** (legacy-edge warnings after the slice).

### 2.1 WP1 — Chat vertical slice

| Slice | Commit | Scope | Tests | Edges |
| --- | --- | --- | --- | --- |
| WP1 | `55ac18a` | Chat vertical slice with principal isolation; pure domain, scoped persistence, thin staff/employee routes | 28 | 183 |

### 2.2 WP2 — Projects, delegation, delivery

| Slice | Commit | Scope | Tests | Edges |
| --- | --- | --- | --- | --- |
| WP2 | `7ec8ffd` | Durable `deliveryMode` + backfill migration; normalized active-code partial unique index; legacy phase writes in one IMMEDIATE transaction with CAS; `features/delivery` seeded (gate constants, cost estimator) | 54 | 183 |

### 2.3 WP3 — AI, tooling, telemetry, platform (3a–3n)

| Slice | Commit | Scope | Tests | Edges |
| --- | --- | --- | --- | --- |
| 3a | `bfeca4a` | Telemetry split (generic SDK lifecycle → `platform/telemetry/provider`; product processors → telemetry feature); phase-write port; OTel packages → `dependencies` | – | 183 |
| 3b | `54858a7` | Audit family → `features/telemetry`; generic transport → `src/platform/ai` behind `platform/ai/contracts` ports | 76 | 177 |
| 3c | `e4c3da1` | Provider workflow (`gateway`, `provider-text`), redaction/compression, tool-wire → `platform/ai` behind recorder/trace/prep ports; product composition stays in `src/ai/model` facade | 81 | 177 |
| 3d | `f4109da` | Project-write `rimora.*` operations → projects behind `ToolExecutionServices.projects`; service-bindings extracted | 83 | 177 |
| 3e | `9deded9` | Database tool family → projects behind the projects port; `database-access` guards stay in tooling | 85 | 177 |
| 3f | `f6c3761` | Context operations → knowledge behind `ToolExecutionServices.contexts` | 87 | 177 |
| 3g | `890abc9` | Skill catalogue operations → knowledge behind `ToolExecutionServices.skills` | 89 | 177 |
| 3h | `5d8f23d` | Roster operations → agents behind `ToolExecutionServices.agents` | 91 | 177 |
| 3i | `b45cef0` | Config operations → workspace behind `ToolExecutionServices.config`; duplicated department helpers deleted | 93 | 177 |
| 3j | `252a3bb` | Finance operations + repository → finance behind `ToolExecutionServices.finance` | 95 | 177 |
| 3k | `6ac8711` | Meeting operations → meetings behind `ToolExecutionServices.meetings` | 97 | 177 |
| 3l | `5fd186c` | Composite inbox/visitors operations split by ownership behind notifications/visitors ports | 101 | 177 |
| 3m | `b6494d8` | Delivery reads split: phases/reports → projects, workflow catalogue → delegation; last operation family leaves tooling infra | 105 | 177 |
| 3n | `4bd4c52` | Streamed bounded response reader: byte-counted chunks raced against abort/deadline through EOF across transport, media and HTTP readers (WP3 closeout) | 116 | 177 |

### 2.4 WP4 — UI and shared contracts (4a–4bb)

| Slice | Commit | Scope | Tests | Edges |
| --- | --- | --- | --- | --- |
| 4a | `9ce0f76` | Generic `components/ui` primitives split out; `BotAvatar` → agents; staff page contracts → app boundary (later superseded by 4c) | 120 | 177 |
| 4b | `0185b3b` | 31 component files → owning feature `ui` trees; generic `AppShell`/`ThemeSwitcher` → `components/layout` | 121 | 177 |
| 4c | `52a4ce3` | Remaining components → feature `ui` trees (`components/` = layout + ui only); cross-feature `ui/` + `server/*actions` seam sanctioned; staff props feature-owned; `page-contracts.ts` deleted | 122 | 177 |
| 4d | `25f1736` | Chat + notification DTOs → owning domains; finance forwards in hub deleted; hub ceiling 987 → 856 | 123 | 177 |
| 4e | `87c1b3a` | Skill/context DTOs → `knowledge/domain/knowledge-dto`; hub 856 → 809 | 124 | 177 |
| 4f | `49c3c21` | Audit/retention vocabulary → audit domain; approval DTOs → approvals domain; `RemoteChannel` → shared; hub 809 → 563 | 125 | 177 |
| 4g | `7a3e2a7` | Project DTO group → projects domain; phase vocabulary → `@/shared/sdlc`; hub 563 → 401 | 126 | 177 |
| 4h | `21cb875` | Provider/agents vocabulary → shared model + agents leaves; `AgentDTO` retired for `AgentRosterDTO`; hub 401 → 349 | 127 | 177 |
| 4i | `7d77bd6` | Tool-request vocabulary → `@/shared/tooling`; meeting DTOs → meetings domain; hub 349 → 286 | 128 | 177 |
| 4j | `df296c0` | Enterprise vocabulary consolidated → workspace domain; hub 286 → 277 | 129 | 177 |
| 4k | `d0fa15d` | Eight delegation DTOs → delegation domain; hub 277 → 171 | 130 | 177 |
| 4l | `2beb793` | AI-call vocabulary out of hub re-export block to client-safe telemetry ui leaf; hub 171 → 124 | 131 | 177 |
| 4m | `21628d4` | All hub re-export forwards deleted (53 importers migrated); hub 124 → 108 | 132 | 177 |
| 4n | `253fc22` | Workflow format vocabulary → `workflows/domain/workflow-format.ts` (enables 4o) | 133 | 177 |
| 4o | `c4cbf16` | `DelegationCockpitDTO` → delegation application layer; hub 108 → 82 | 134 | 177 |
| 4p | `4d07118` | `Workspace` aggregate → `workspace/application/workspace-view`; hub 82 → 45 | 135 | 177 |
| 4q | `d85576e` | Verification vocabulary distributed (retrieval + delivery homes); **`src/lib/types.ts` hub deleted** | 136 | 177 |
| 4r | `da74cc0` | Mermaid modules → visual-guide layers; first WP4 edge drop (173) | 137 | 173 |
| 4s | `e29cd3f` | Office scene stage 1/4: prelude (types, picking, palette) extracted; ceiling 2673 → 2464 | 138 | 173 |
| 4t | `253c885`* | Office scene stage 2/4: building helpers factory; ceiling 2464 → 2232 | 139 | 173 |
| 4u | `7a90f46` | Office scene stage 3/4: shell/furniture/persisted/labels factories; ceiling 2232 → 1708 | 140 | 173 |
| 4v | `271ab25` | Office scene stage 4/4: bots/workstation/presence/walk/camera subsystems; ceiling 1708 → 987 | 141 | 173 |
| 4w | `75bd4ac` | AgentsConsole leaf sub-components extracted; ceiling 1812 → 980 | 142 | 173 |
| 4x | `026d2bf` | AgentsConsole Editor decomposed (hook + 5 sections); ceiling 980 → 285 | 143 | 173 |
| 4y | `fbb37f1` | Office panels split per-panel; ceiling 1783 → 1114 | 144 | 173 |
| 4z | `fb7aa06` | ChatPanel decomposed; `panels.tsx` deleted | 145 | 173 |
| 4aa | `9cfa81e` | OfficeView cards extracted; ceiling 1684 → 922 | 146 | 173 |
| 4ab | `ef6f31e` | OfficeView orchestrator decomposed; ceiling 922 → 70 | 147 | 173 |
| 4ac | `8e7beec` | GuideView split by section; ceiling 1657 → 148 | 148 | 173 |
| 4ad | `e91fa62` | FinanceConsole decomposed; ceiling 1208 → 96 | 149 | 173 |
| 4ae | `f9170d1` | ModWorkspaceConsole decomposed; ceiling 1139 → 32 | 150 | 173 |
| 4af | `a1af6f9` | SmartVirtualOfficeScene decomposed; ceiling 1050 → 41 | 151 | 173 |
| 4ag | `16438b8` | DelegationCockpit decomposed; ceiling 1007 → 29 | 152 | 173 |
| 4ah | `b818100` | OfficeLayoutEditor decomposed; ceiling 955 → 23 (named extraction list complete) | 153 | 173 |
| 4ai | `3b111fb` | AiCallsConsole decomposed; ceiling 824 → 81 (remaining UI ceilings dispositioned into WP4) | 154 | 173 |
| 4aj | `4142173` | WorkflowView decomposed; ceiling 789 → 22 | 155 | 173 |
| 4ak | `f94c460` | ProjectLifecyclePanel decomposed; ceiling 755 → 168 | 156 | 173 |
| 4al | `0df1558` | ManagementDashboard decomposed; ceiling 709 → 20 | 157 | 173 |
| 4am | `8f9d78f` | ContextsConsole decomposed; ceiling 550 → 18 | 158 | 173 |
| 4an | `5f0161f` | MeetingComposer decomposed; ceiling 532 → 21 | 159 | 173 |
| 4ao | `dc8d9ca` | HitlCenter decomposed; ceiling 499 → 14 | 160 | 173 |
| 4ap | `11b986a` | Visual-guide diagrams data split per-set; ceiling 475 → 11 | 161 | 173 |
| 4aq | `c1f0f27` | PhaseGatePanel decomposed; ceiling 462 → 18 | 162 | 173 |
| 4ar | `ec2d81d` | SkillsConsole decomposed; ceiling 452 → 20 | 163 | 173 |
| 4as | `1ecbce2` | DashboardView decomposed; ceiling 422 → 18 | 164 | 173 |
| 4at | `c1d4f73` | VisualGuideView decomposed; ceiling 393 → 20 | 165 | 173 |
| 4au | `3cba7b8` | MermaidDiagram decomposed; ceiling 376 → 15 | 166 | 173 |
| 4av | `7b0ffeb` | ChatToolGatesConsole decomposed; ceiling 360 → 20 | 167 | 173 |
| 4aw | `d3b7a93` | ToolsLauncher decomposed; ceiling 359 → 14 | 168 | 173 |
| 4ax | `5295ebe` | bot-glb split (load/cues/types/pool); ceiling 354 → 13 | 169 | 173 |
| 4ay | `e8f0544` | CreateProjectForm decomposed; ceiling 352 → 20 | 170 | 173 |
| 4az | `72a82dc` | ProjectDetailView decomposed; ceiling 347 → 20 | 171 | 173 |
| 4ba | `77270cc` | OrganizationView decomposed; ceiling 323 → 28 | 172 | 173 |
| 4bb | `a91bbc5` | EmployeeWorkstationView decomposed; ceiling 311 → 24 — **every UI ceiling entry lowered** (`src/lib/*` entries deferred to WP6, retired there) | 173 | 173 |

### 2.5 WP5 — Workers and runtime packaging

| Slice | Commit | Scope | Tests | Edges |
| --- | --- | --- | --- | --- |
| 5a | `bb3660e` | Five `scripts/*worker*.mjs` → `src/workers` (supervisor port, meetings pool/worker, delegation + SDLC runners); Dockerfile/compose packaging updated; scripts deleted | 186 | 173 |

### 2.6 WP6 — Retire compatibility (6a–6ah)

| Slice | Commit | Scope | Tests | Edges |
| --- | --- | --- | --- | --- |
| 6a | `ccf6a5b` | `request-body` → `platform/http`; `constant-time` forwarder deleted; first retirement guard test | 187 | 173 |
| 6b | `6b958be` | `lib/ai` + `lib/employee` + leaves deleted; provider vocabulary → `@/shared/model` | 188 | 173 |
| 6c | `34e5bcd` | `lib/tooling/contracts` forwarder deleted; 76+ importers → `@/ai/tools/contracts` | 189 | 173 |
| 6d | `0318a63` | `lib/theme` → `components/layout/theme.ts` | 190 | 173 |
| 6e | `708ded9` | Meetings family (10 modules) lib → `features/meetings` layers | 191 | 165 |
| 6f | `967b686` | Projects family lib → projects domain/infrastructure | 192 | 161 |
| 6g | `65e1214` | Knowledge/workflows families lib → owning features; `@/shared/rank` enabled | 193 | 153 |
| 6h | `d564a6f` | Workspace/identity leaves lib → features; `api-guard` absorbed into `identity/server/access.ts` | 194 | 145 |
| 6i | `f8947ea` | `lib/hierarchy` + `lib/data` partitioned into owning features/read models | 195 | 141 |
| 6j | `6d2c1fe` | Chat/employee prompt families (14 modules) lib → features; chat barrel detoxed | 196 | 135 |
| 6k | `be7796a` | Management boards → `projects/domain` modules; SDLC catalogue → `@/shared/sdlc` | 197 | 135 |
| 6l | `199f1e0` | Forwarders + small leaves retired; `process-lock`/`retry-sqlite` → `platform/db`; approvals barrel detoxed | 198 | 138 |
| 6m | `2a7795c` | Delegation family lib → delegation feature; pure lifecycle policy → `delegation/domain/lifecycle` | 199 | 129 |
| 6n | `1fd5dfa` | Audit family lib → `features/audit` + retention seam | 200 | 123 |
| 6o | `43b479d` | Tooling mechanical batch (25 modules) lib → tooling/feature/platform homes | 201 | 115 |
| 6p | `7004364` | Tooling application core lib → tooling infra; policy/registry forwarders deleted | 202 | 105 |
| 6q | `fa45a84` | Deepagent family split by responsibility (delegation/meetings/delivery/platform-ai) | 203 | 96 |
| 6r | `a7b0a30` | Delivery harness subdomains (41 modules) lib → delivery layers + gate/harness seams | 204 | 32 |
| 6s | `c5ecd97` | Delegation harness (14 modules) lib → delegation; narrow dispatch/contract/report seams | 205 | 12 |
| 6t | `3255c70` | SDLC core → `@/shared/sdlc`; service-bindings → tooling infra behind 8 tool seams; **`src/lib` deleted** | 206 | 10 |
| 6u | `721586f` | `@/db` forwarders retired; **`src/db` deleted** (~150 importers repointed) | 207 | 10 |
| 6v | `0051030` | 29 in-budget size ceilings deleted outright | 208 | 10 |
| 6w | `f42061b` | Ceiling extractions: canonical-evidence, checkpoint split | 209 | 10 |
| 6x | `fd5c5b3` | Ceiling extractions: meeting-facts, continuation-queue | 210 | 10 |
| 6y | `97547ca` | Ceiling extractions: chat-loop-call, gate-validation | 211 | 10 |
| 6z | `6868bd8` | Ceiling extractions: nav-sections, obstacles | 212 | 10 |
| 6aa | `40810c6` | All 5 route-function ceilings deleted (in-file handler helpers) | 213 | 10 |
| 6ab | `3fb63f6` | `report-graph` messages/prompts; `ai-call-reads` | 214 | 10 |
| 6ac | `72aaa8a` | CLI splits (redact/dto); cr-actors/intake-stages | 215 | 10 |
| 6ad | `89473ad` | `audit.ts` DAG; `dispatch.ts` contract/child split | 216 | 10 |
| 6ae | `91920eb` | Orchestrator DAG; async kernel/admission/settlement split | 217 | 10 |
| 6af | `af93eca` | Deepagent-reports DAG; ai-call-format vocab/usage/redaction/dto split | 218 | 10 |
| 6ag | `de6709d` | `scene.ts` factory split (setup/micro-sim/bot-update/frame) | 219 | 10 |
| 6ah | `096c87e` | Project-delegation 7-module DAG — **size ceilings reach zero (both maps empty)** | 220 | 10 |

### 2.7 WP7 — Legacy edge burn-down (7a–7f)

| Slice | Commit | Scope | Tests | Edges |
| --- | --- | --- | --- | --- |
| 7a | `7e1a660` | `redactMemory` + preview-mask vocabulary → `@/shared/redaction`; `VirtualFsPrincipal` → `versioned.ts` (retires platform→delivery edge + type cycle) | 221 | 8 |
| 7b | `64955a8` | `McpAgentIdentity`/`activeMcpAgent` → `mcp-agent-identity.ts` leaf; auth↔oauth cycle broken (`no-circular` baseline empties) | 222 | 7 |
| 7c | `5f11655` | Span-context store → `platform/ai/span-context.ts` (single ALS); transcript/model types → canonical platform gateway | 223 | 5 |
| 7d | `0c3953b` | `callProviderTurn` injected into `RimoraProviderChatModel` (required dep); bound at the 3 instantiation sites | 224 | 4 |
| 7e | `127df10` | Knowledge + lifecycle/sprint seeds → feature infra behind `server/seed-actions` seams; bootstrap orchestration → workspace infra; platform bootstrap deleted | 225 | 1 |
| 7f | `1dc8e25` | Demo/department/finance seeds → feature infra + seams; platform seed index deleted — **baseline empty (0 warnings / 0 errors)** | 226 | 0 |

## 3. Canonical homes index (post-migration)

### 3.1 Pure contracts — `src/shared/` (16 modules, dependency-free)

`sdlc` (phase catalogue + local builders) · `rank` (hierarchy/rank vocabulary) · `model` (provider/model vocabulary) · `tooling` (tool-request vocabulary) · `priority` (priority levels) · `management-style` · `result` (`ActionResult`) · `scrum` · `meeting` (meeting types) · `guest-gate` · `remote-execution` · `avatar` · `redaction` (preview masks + `redactMemory`) · `bounded-response` (streamed bounded reader) · `db-schema-types` · `approval-approvers`. Enforced by the `shared-pure` error rule.

### 3.2 Generic platform (no feature/app/ai imports — `platform-not-up` at zero)

- `platform/db/`: `client`, `database-config`, `process-lock`, `retry-sqlite`, `schema/**` (canonical persistence schema), `repositories/ai-call-spans`, and `seed/core.ts` only (migrations, clean-enterprise-mode gate, `DAY`) — all product seed policy moved out in WP7.
- `platform/ai/`: `contracts` (ports: `AiCallRecorder`, `StartInferenceTrace`, `PrepareSystemPrompt`, tracing types), `gateway`/`provider-text`/`provider-transport`/`provider-slots`/`provider-endpoints`/`request-shaping` (generic transport behind ports), `tool-wire`, `model-gateway` (redaction/compression), `provider-model`/`provider-transcript` (LangChain adapter; `callProviderTurn` injected since 7d), `span-context` (single ALS store), `report-guard`, `contract-summary`.
- `platform/auth/`: generic primitives `password`, `constant-time`, `session-rules`, plus pure policy leaves (`credential-rules`, `ceo`, `bootstrap-rules`, `guest-grant`, `operator-wording`) — see the §10 disposition in §5. Product identity composition lives in `features/identity`.
- `platform/http/` (`request-body`, `csrf`) · `platform/config/` (incl. `delegation-flags`) · `platform/telemetry/provider` (generic OTel SDK lifecycle).

### 3.3 Feature seed homes (WP7 end state)

| Seed responsibility | Home | Cross-feature seam |
| --- | --- | --- |
| Skill definitions + context seed | `features/knowledge/infrastructure/knowledge-seed.ts` | `knowledge/server/seed-actions.ts` |
| Project lifecycle phases/reports | `features/projects/infrastructure/lifecycle-seed.ts` | `projects/server/seed-actions.ts` |
| Sprint history | `features/projects/infrastructure/sprint-seed.ts` | (same seam) |
| Finance + forecast seed | `features/finance/infrastructure/seed.ts` | `finance/server/seed-actions.ts` |
| Demo workspace seed (+ data) | `features/workspace/infrastructure/demo-seed.ts`, `demo-data.ts` | `workspace/server/seed-actions.ts` |
| Department backfill | `features/workspace/infrastructure/department-backfill.ts` | (same workspace seam) |
| Aggregated memo reset | `features/workspace/infrastructure/seed-memo.ts` | (same workspace seam; consumed by clean-start) |
| Bootstrap orchestration | `features/workspace/infrastructure/bootstrap.ts` (binding `workspaceBootstrapRepository`) | `workspace/server/bootstrap.ts` → `instrumentation.ts` |

### 3.4 Cross-feature seam pattern

Feature-to-feature consumption goes through exactly three sanctioned paths (`feature-isolation` error rule): the target feature's barrel (`index.ts`, application/domain surface only — server-only infrastructure stays off barrels), its `ui/` leaves, or its narrow `server/*actions*.ts` seams (one engine family per seam; wide seams became cycle hubs in 6s and are not repeated). Established seam families include `*/server/seed-actions.ts` (WP7), `*/server/tool-actions.ts` (8 features, 6t), delivery `gate/harness/version/report/phase-report-actions`, delegation `dispatch/contract/report/deepagent/engine-actions`, and tooling `orchestrator/persistence/mcp-actions`.

### 3.5 Workers

`src/workers/` owns all composition roots: `supervisor.ts` (generic lifecycle port), `index.ts`, `meetings/{worker,pool}.ts`, `delegation/{runner,worker,sdlc-worker}.ts`. Scripts under `scripts/` are thin entrypoints only.

## 4. Final gate results (recorded 2026-12-25, HEAD `f7fb9e0` pre-closeout)

| Check | Command | Result |
| --- | --- | --- |
| Type checking | `npm run typecheck` | PASS |
| Lint (incl. size budgets) | `npm run lint` | PASS |
| Architecture rules + ratchets | `npm run lint:arch` | **1297 modules, 6203 dependencies, 0 warnings, 0 errors** |
| Local Node suite | `npm test` | **226/226 pass** (closeout guard adds 1 → 227) |
| Production build | `npm run build` | PASS |
| Browser journey | `npm run test:e2e` | Not run — Playwright harness/browser runtime unavailable in sandbox (unchanged disclosure) |
| Production image | Docker build | **Not run — no Docker runtime in sandbox** (see §6 residual R1) |

## 5. Acceptance & approval disposition register

Closes the CR's unchecked §6 acceptance criteria and §10 approval items. "Satisfied" claims cite executable evidence, per CR §7 ("never infer a pass from source inspection").

### 5.1 CR §6 acceptance criteria

| Item | Disposition | Evidence |
| --- | --- | --- |
| Route URLs/params/groups/feature names/public contracts stable | Satisfied | Route+page file surface byte-identical between base `bbacc8b` and HEAD (74 files, same paths incl. dynamic segments — verified by `git ls-tree` diff at closeout); WP1 route-contract tests pin JSON contracts; build PASS |
| `app` + route handlers contain delivery concerns only | Satisfied | `db-boundary` at 0 warnings (no `src/app` file imports persistence directly); `features-not-up` error rule green; handlers thinned in WP1 and helper-extracted in 6aa; pages compose feature server loaders with feature-owned props (4c) |
| Domain/application purity; infrastructure implements ports | Satisfied | `domain-pure`, `application-ports-only`, `business-no-node/framework` are error-severity rules at 0 errors; policy extracted to domains (gates criteria 6r, verification verdict 4q, sprint/project maths 6f); WP3 port pattern (`ToolExecutionServices`, platform contracts) is the binding model |
| `platform` has no up-imports; ports pure and owned | Satisfied | WP7: `platform-not-up` 0 warnings; `src/lib` + `src/db` deleted; ports owned in `platform/ai/contracts` and `@/shared/*` under the `shared-pure` error rule |
| AI/tooling/telemetry ownership + production dependency boundaries verified | Satisfied, one caveat carried | WP3 slices 3a–3n (ownership moves + bound/unbound port tests); all `@opentelemetry/*` packages in `dependencies`, none in `devDependencies` (verified at closeout); `ai-public-use-cases` error rule green. Caveat: production **image** build not run (R1 below), same disclosure already recorded under WP5/§6 |
| Legacy edges + size ceilings decrease; no new baseline hides violations | Satisfied | Edges 187 → 0 (WP7); sizes → 0 (6ah); `check.mjs` errors on any unbaselined or stale entry; temporary WP6 retargets (6l/6q/6s) retired within the programme — final state has no entries at all |
| Canonical documentation/test references restored or reconciled; local check results recorded | Satisfied by reconciliation | `tests/` tree restored (226→227 tests, incl. contract guards pinning every retirement); final gate results recorded in §4 above. Historical `README.md` / `docs/AI_CONTEXT.md` / `docs/testing/tier1-3-verification.md` remain absent **by deliberate disposition** — superseded by CR + this ledger + target docs; not restored |

### 5.2 CR §10 approval items

| Item | Disposition | Evidence |
| --- | --- | --- |
| Staff-page view-model location | Decided (evolved) | 4a placed contracts at `app/(staff)/page-contracts.ts`; 4c superseded it: feature-owned props files (`features/*/ui/*-props.ts`), app aggregate deleted — feature UI may not import the app layer |
| Generic auth vs product identity ownership | Decided, recorded deviation retained | Decision recorded in target §9.5. Implemented split: generic primitives + pure policy leaves in `platform/auth` (password hashing, constant-time, session liveness, credential/CEO rules — dependency-light leaves consumed feature→platform); product composition in `features/identity` (`server/access.ts` absorbed `api-guard` in 6h; credentials/session infra feature-owned). Deviation: `credential-rules`/`ceo`/`bootstrap-rules`/`operator-wording` leaves remain in platform rather than moving to identity — they are pure, widely consumed, and no gate requires the move |
| RIMORA product tool operation ownership | Decided + implemented | WP3 slices 3d–3m: every `rimora.*` operation family relocated to its owning feature behind `ToolExecutionServices` ports, bound by the tooling composition root; WP6 6t moved bindings to `features/tooling/infrastructure/service-bindings.ts` behind 8 per-feature `server/tool-actions.ts` seams |
| Worker loader/image/Compose packaging approach | Decided + implemented | WP5 slice 5a: entrypoints in `src/workers`, existing Node loader reused unchanged, Dockerfile copies `src` wholesale, profile-gated `workers` compose service; pinned by `tests/contract/workers-packaging.test.mjs` (image build itself: R1) |
| Compatibility forwarder policy per slice | Decided + executed | Rule applied from 6a: remove only at zero callers, never add a baseline entry to pass; executed to completion — `@/lib/*`, `@/db*`, `components/ui.tsx` hub, seed index all deleted with guard tests (`tests/contract/lib-retirements.test.mjs`) |

## 6. Residual register (explicitly not closed by this programme)

| # | Residual | Disposition |
| --- | --- | --- |
| R1 | Production Docker image build/startup never executed (no Docker runtime or registry access in sandbox); evidence is the packaging contract test + entrypoints run via the image's own loader path | **Open — run host-side before merge/release.** Does not block the architecture closeout; carried from WP5 |
| R2 | CR §9: employee password rotation + deliberate session revocation | Separate CR required; untouched by this programme |
| R3 | CR §9: bounded presence bodies, complete JSON-shape validation (staff API 401 mapping exists via `identity/server/access.ts` + thin app helper since 6h) | Separate CR for the remaining validation work |
| R4 | CR §9: conditional CLI/sandbox/sidecar/legacy remote-execution confinement + result semantics | Capabilities remain default-off; separate security approval + CR required before enabling |
| R5 | CR §9: structured redacted logging, bounded queue acquisition, durable limits | Telemetry runtime deps done (WP3); the logging/queue/limits items remain a separate CR |
| R6 | CR §9: account-scoped employee browser chat state | **Closed in WP1** (account-scoped browser state; cross-principal tests) |
| R7 | Browser e2e journeys (`npm run test:e2e`) not run in sandbox | Open with R1 — run where the Playwright runtime exists |

## 7. Closeout statement

WP0–WP7 are complete. The migration ends with: no `src/lib`, no `src/db`, no legacy dependency baseline, no size ceilings, and every architecture rule in `.dependency-cruiser.cjs` enforced at zero warnings/zero errors. The remaining work is the host-side verification in R1/R7 and any separate CRs raised from §6 — none of it is architecture migration.
