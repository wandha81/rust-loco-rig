# RIMORA v1.4 Simulation — Unified Review & Roadmap (v3, final)

> **Synthesis of the initial review and both peer reviews:** the *initial review* (architecture
> gap + "simulate in Rust" strategy), **Peer Review A** (translation table, capability map,
> file/line evidence, ranked P0/P1/P2, deferrals, build order), and **Peer Review B** (roadmap
> restructure, multi-tenancy P0, crate-availability audit). The full record of both peer reviews
> — Review A digest, Review B verbatim, `Cargo.lock` verification, and claim-by-claim
> dispositions — is archived in [`RIMORA-PEER-REVIEWS.md`](RIMORA-PEER-REVIEWS.md). This document
> is the single authoritative plan (v3, final). The M0 simulation kernel is implemented under
> `src/services/{model,workflow,policy,seal,ledger,tenancy}.rs` + `src/controllers/runs.rs`.

---

## 0. Final verdict (as of v3)

The base repo is a **well-built single-agent chat POC** (database-free Loco 1.4 + Rig 0.27, one
OpenAI/Ollama agent, in-memory conversations). The RIMORA diagram describes a **governed workflow
system**: 5 swimlanes, 6 human-in-the-loop gates with an approval ledger, sealed TDD contracts
(SHA-256), a versioned enterprise ontology, tiered RAG (T0–T4), loop-breaker policies, and an
OTel-native observability plane. The valuable move was **not** to port the diagram literally (it
is drawn for LangGraph + Next.js + Postgres) but to implement its *simulation-relevant semantics*
in this Rust stack, in dependency order: (1) deterministic/offline simulation mode, (2) an
explicit workflow state machine with gates + ledger + seals + breakers, (3) SQLite
checkpoint/governance persistence, (4) a real PH04 red→green loop against a fixture repo, and
only then (5) ontology slices, RAG tiers, and the OTel/cost plane.

**This branch delivers the M0 kernel for exactly that semantics:** an offline scripted `FakeModel`
with failure injection (`model.rs`), an explicit `WorkflowRun` state machine with pure gate
routers (`workflow.rs`), policy-as-code RBAC/breakers/defect routing (`policy.rs`), SHA-256 seals
+ TamperGuard (`seal.rs`), a tamper-evident hash-chained approval ledger (`ledger.rs`),
tenant-scoped access (`tenancy.rs`), and a tenant-checked HTTP surface
(`POST/GET /api/runs`, decisions, `/ledger` with a `chain_valid` tamper indicator) — 26 offline
unit tests across the six modules. **Not yet done:** the PH04 fixture runner (P0-4 remainder),
SQLite persistence (P0-5 — blocked offline; `rusqlite` not in `Cargo.lock`, no crates.io access),
`Gate*_Norm` authz hardening (P0-3 remainder), role agents (P0-7), chat-path fixes (P0-8),
supervisor briefings (P0-9), and the P1 fidelity layer. **The kernel is uncompiled in this
sandbox** (no `cargo` toolchain); `cargo test` is the first action in a network-enabled
environment.

---

## 1. Translation principle: diagram → this repo (the key reconciliation)

Both reviews agree: **build the Rust equivalents that produce the same *observable simulation
behaviour*. Do not build** LangGraph `interrupt()` in Python, a Next.js BFF, an OTLP ingest
route, `sqlite-vec`, Postgres+RLS, or a separate Supervisor *service*.

| Diagram concept | Rust/Loco/Rig equivalent to build instead |
|---|---|
| LangGraph StateGraph + checkpointer (T0a) | Explicit `WorkflowRun` state machine + SQLite checkpoint row per transition; resume = reload row |
| `interrupt() → ApprovalLedger` (W1) | Run status `WaitingForGate(gate_id)` + `POST /api/runs/{id}/decisions`; handler returns from gate |
| Supervisor Service (S1–S5 contexts) | One `Supervisor` module producing a **deterministic briefing** from run state per phase |
| Policy-as-Code / `Authorizer.can()` | Pure functions in `services/policy.rs` fed by `config/policy.yaml` (thresholds, allowlists, breaker limits as data) |
| MCP Tool Gateway | Rig `Tool` implementations behind a per-phase allowlist trait (`ToolGateway`); add `rmcp` only later |
| Ontology Registry / Slice Compiler | Versioned `config/ontology/v1.yaml` (+SHA) filtered per phase/role into preamble + tool allowlist |
| T0b governance state | SQLite tables: `breaker_counters`, `seal_hashes`, `budget_ledger` |
| T1–T4 RAG tiers | T1 = in-memory per-run cache; T2 = SQLite FTS5 first, Rig `InMemoryVectorStore` for embeddings; T3 = SQLite lineage tables; T4 = `superseded` flag, not a separate store at POC scale |
| GraphRAG recursive CTE (W5) | One recursive-CTE query over T3 *after* T3 tables exist; before that, plain joins |
| OTel-native Next.js BFF (D1–D8) | `tracing` spans with `rimora.*`/`ont.*`/`gen_ai.*` attrs + `ModelGateway` wrapper + SQLite `spans` table + `GET /api/runs/{id}/trace`·`/cost`. No BFF, no OTLP collector (D5–D7 simulated; D1–D4, D8 simplified) |
| Sandbox runner | `tokio::process::Command` on a **copied fixture repo** in a temp dir, allowlisted argv, timeout, no network; never a shell tool handed to the LLM |

---

## 2. What exists today (evidence, from peer review + initial review)

| Area | Current state | Evidence |
|---|---|---|
| Agents | Exactly **one** agent, one preamble, `max_tokens(1024)` hardcoded | `src/services/ai.rs:13,122-157` |
| Contract with model | Plain `String` in/out; `rig::completion::Chat::chat()` discards token usage | `src/services/ai.rs:20-29,103-120` |
| Tools | **None** — no Rig `Tool` attached | `src/services/ai.rs` (no `Tool`/`tool`) |
| Workflow | **None** — a conversation is the only state | `src/services/conversations.rs` |
| Persistence | In-memory `HashMap`; lost on restart (by design) | `src/services/conversations.rs:47-49` |
| Locking hazard | Per-conversation lock **held across the LLM call**, serializing that conversation | `src/services/conversations.rs:137-141` |
| Auth/RBAC | None — anyone can list/read/delete any conversation | `src/controllers/chat.rs` |
| Errors | Flattened to `String`; retryable vs fatal indistinguishable | `src/services/ai.rs:37-40` |
| Observability | `tracing` declared, Loco logger config only; no spans/cost/trace endpoint | `Cargo.toml:25-26`, `config/*.yaml` |
| Loco machinery | Workers/tasks are empty stubs | `src/app.rs:50-55` |
| Tests | 2 trivial unit tests; no controller/workflow/fake-provider tests | `src/services/{ai,conversations}.rs` |
| Vendored Rig | Trimmed to OpenAI+Ollama; `derive`/**not** enabled, `rmcp` present-unused; `tool/`,`pipeline/`,`vector_store/in_memory_store.rs`, embeddings, `telemetry/` present | `Cargo.toml:18`, `vendor/rig-core/src/{tool,pipeline,vector_store,telemetry}` |
| `.gitignore` | already ignores `*.sqlite*` → SQLite-backed sim is low-friction | `.gitignore` |

Reusable core is real but thin (~610 LOC): Loco routing/SharedStore wiring, provider-neutral
agent construction, conversation storage, clean text-only UI shell. **Everything RIMORA-specific
must be added.**

---

## 3. Capability map (diagram node → today → first concrete step)

| Diagram element | Today | First concrete step |
|---|---|---|
| PH01 Intake / PH02 Charter | Absent | `delivery_intent` enum on `WorkflowRun`; charter = structured output |
| Gates 1–3, ShellGate, Emergency, Change (`interrupt()`) | Absent | `WaitingForGate` status + decisions endpoint + ledger |
| `ApprovalLedger` (W1) | Absent | SQLite `approvals` table, append-only |
| Gate seals `DocSeal1/2/3`, `test_suite_sha256`, `ont_v` | Absent | `sha2` over canonical artifact bytes; seal record |
| PH03 Design Lead + reviews + RTM | Absent | Role agents w/ structured outputs; RTM rows in T3 |
| TDD Contract Author + Ontology Binder | Absent | Sealed test files in fixture repo + ontology YAML |
| PH04 Red-Green-Refactor, `RedGate`, `TamperGuard`, `MutationPolicy` | Absent | Fixture repo + copied-workspace runner + hash re-check |
| PH04 ShellGate / sandboxed runner | Absent (no shell access) | Allowlist runner service; ShellGate only for non-allowlisted |
| PH05 independent QA + flake quarantine | Absent | QA = re-run sealed suite in *fresh copy* + classify |
| Breakers + T0b counters | Absent | Pure policy fns + counters table |
| Defect classifier routing (code/ontology/design/contract) | Absent | One router fn w/ 4-way enum |
| Supervisor contexts S1–S5 | Absent (one generic prompt) | Deterministic briefing generator |
| PolicyEng / RBAC / `ActionValidator` | Absent | `policy.rs` + typed coder actions |
| Ontology plane + self-evolving loop | Absent | Versioned YAML registry + slice filter; evolution = human-approved |
| Context Broker + Hybrid Retriever + GraphRAG | Absent | FTS5 broker over sealed artifacts; embeddings second |
| Memory tiers T0a–T4 | T0a-ish only: in-memory history | SQLite checkpoints/governance; T1 cache; folder convention for T4 |
| Seal ingest / invalidator | Absent | `seal()` writes chunks+FTS+lineage atomically |
| Model Gateway (D4) | Absent; usage discarded | `ModelGateway` wrapper: usage capture, pricing, hash-only logging |
| OTel SDK/processors/span store (D1–D5) | Absent | `tracing` spans → SQLite `spans` |
| Trace viewer / cost dashboards (D6–D7) | Absent | Two read-only JSON endpoints + minimal UI panels |
| EvalFeed auto-proposals | Absent | **Defer**; manual propose-threshold button later |
| Ops workflow S5 (PH06/PH07, PIR, CR, emergency) | Absent | **Defer** to a stub; build delivery loop first |
| PH08 closure / RTM archive | Absent | Terminal transition + RTM export endpoint |

---

## 4. Ranked improvements (priority = simulation value ÷ cost, respecting dependencies)

### P0 — the simulation kernel (without these it is still a chatbot)

- **P0-1 Deterministic `fake` provider** — `ChatModel` trait + `FakeModel` (scripted by
  `config/scenarios/*.yaml` / embedded defaults) selected by `AI_PROVIDER=fake`. Makes the whole
  PH01→PH05 demo runnable in CI, offline, deterministically, *including failure injection*
  (gate rejection, failing test, tamper, flake, breaker trip) — where the diagram's value lives.
  *(Implemented: `src/services/model.rs`.)*
- **P0-2 Explicit workflow run + state machine** — `WorkflowRun` with pure transition/router
  functions mirroring the diagram's edge labels; typed artefact structs with `serde(deny_unknown_fields)`
  produced via Rig extractor / strict JSON parse + validation fn. New `runs` routes.
  *(Implemented: `src/services/workflow.rs` — run state, routers, artefacts, in-memory store.)*
- **P0-3 Gates + ApprovalLedger (the `interrupt()` sim)** — `WaitingForGate` status, decisions
  endpoint, append-only `approvals` (W1 columns), per-gate `Gate*_Norm` validate-before-route.
  *(In-memory half implemented: decisions endpoint + per-run approval records + tamper-evident
  hash-chained ledger in `ledger.rs` + tenant-checked routes; `Gate*_Norm` validation
  outstanding.)*
- **P0-4 Seals, TDD red→green, tamper guard vs fixture repo** — `sha2` over sealed tests +
  ontology; copy fixture to temp workspace → `RedGate` runs `cargo test` (allowlisted, timeout) →
  Coder returns typed patch → `TamperGuard` re-hashes → green → signed report. PH05 = same suite
  in a *second fresh copy*. Never expose a shell tool to the model.
  *(Hashing half implemented: `seal.rs` compute/verify, deterministic + tamper-detecting;
  fixture repo + copied-workspace runner outstanding.)*
- **P0-5 Persistence: SQLite checkpoint + governance (T0a/T0b)** — `rusqlite = {features=["bundled"]}`
  (`.gitignore` already anticipates `*.sqlite`); idempotent `src/db/schema.sql`; `runs`,
  `approvals`, `seals`, `breaker_counters`, `spans`. Defer `sqlx`/SeaORM + Loco migrations.
- **P0-6 Policy-as-code + breakers + typed actions (pure, cheap, high fidelity)** — `Authorizer.can`,
  breaker thresholds as **data** in `config/policy.yaml`, `MutationPolicy` distinct from `CmdPolicy`,
  typed coder actions validated by `ActionValidator`, defect classifier.
  *(Implemented: `src/services/policy.rs` — roles, authorizer, breakers, classifiers, refusal codes.)*
- **P0-7 Role agents from one factory** — `config/agents.yaml` per role (preamble/model/max_tokens/
  tools/output_schema); `AiService::agent_for(role)`; kill the single generic prompt.
- **P0-8 Fix chat-path hazards** — release conversation lock before LLM call; budget/truncate
  history; provider timeout + typed `AiError::{Unconfigured,Transient,Provider,InvalidOutput}`.
- **P0-9 Supervisor = deterministic briefing, not an LLM call** — template from run state (phase,
  pending gate + hashes, breaker counters, budget, open defects, ont version/slice). Reproduces the
  "Supervisor (context: Sx)" nodes visibly without burning tokens.

### P1 — fidelity

- **P1-1 RAG/Context Broker, sequenced honestly:** FTS5 first (no new deps beyond bundled rusqlite),
  embeddings second (vendored providers → Rig `InMemoryVectorStore` + RRF), graph third (T3 lineage
  + one recursive CTE). **Not** `sqlite-vec` at POC scale.
- **P1-2 Ontology plane, minimal but real** — `config/ontology/v1.yaml` + SHA; `SliceCompiler`
  filters by phase/role into preamble + tool allowlist; "self-evolving" = human-approved candidate
  `v2` diff shown at Gate 2 re-seal.
- **P1-3 Rig tools behind a gateway** — implement `Tool` by hand (skip `#[rig_tool]` derive macro,
  needs `derive` feature); `ToolGateway` = per-phase allowlist. Add `rmcp` only if external MCP needed.
- **P1-4 Observability translated to Rust** — switch to usage-bearing completion API inside a
  `ModelGateway` wrapper (cost, hash-only logging — **never** prompt/response bodies, this is D8);
  `tracing` spans → SQLite `spans` (append-only trigger); `GET /api/runs/{id}/trace` + `/cost`.
- **P1-5 UI for the simulation** — run header/stepper, gate panel, seal viewer, breaker counters,
  evidence log, trace/cost tabs, scenario picker. Keep text-only rendering (a good property).
- **P1-6 Test the simulation like a product** — router/breaker/policy table tests (cheapest,
  highest value), fake-provider end-to-end run test, tamper-guard test, restart-resume test,
  controller authz tests. Keep `cargo test` fully offline as the CI gate.

### P2 — defer / do not build for the simulation

- **S5 Ops workflow** (PH06/PH07, PIR, CR budget, emergency hotfix): stub only after delivery loop.
- **Self-evolving ontology, EvalFeed auto-tuning, autonomous Supervisor service**: simulate as
  human-approved proposals / deterministic briefings.
- **Next.js BFF, OTLP ingest, AgentPrism viewer, dual-write span processors**: BFF-specific plumbing;
  SQLite span store + JSON tree simulates the *observable behaviour*.
- **Postgres+RLS, signed seals/approvals, PII-SLM redaction + surrogate vault, prompt
  compression/caching/routing-fallback**: production hardening; keep config slots, implement on exit from POC.
- **Non-functional QA** (load/DAST/mutation): PH05 sim = sealed-suite rerun + `cargo clippy` at most.

---

## 5. Recommended first vertical slice (build order)

1. `ChatModel` trait + `FakeModel` + scenarios (P0-1) — **done in `model.rs`**
2. `WorkflowRun` + routers + typed artefacts + runs routes, in-memory store (P0-2, P0-7) — **run/routers done in `workflow.rs`**
3. Gates + ledger + decisions endpoint + gate UI panel (P0-3)
4. Policy/breakers as config + pure fns (P0-6), deterministic supervisor (P0-9) — **policy done in `policy.rs`**
5. Seals + fixture repo + runner + TamperGuard + PH04/PH05 (P0-4)
6. SQLite persistence for runs/approvals/seals/counters (P0-5)
   → **Demo:** pick scenario → PH01→Gate1 approve→PH03→Gate2 seal→PH04 red→green
   (tamper scenario caught)→PH05→Gate3→closed, all offline, restart-safe.
7. Then P1: FTS5 broker → ontology slices → tools → spans/cost → lineage CTE.

### Module layout (additions only; existing files stay)

```
src/services/
  ai.rs            (existing; later behind ChatModel trait)
  model.rs         (NEW: ChatModel trait, FakeModel, scenario scripts)      [P0-1, done]
  workflow.rs      (NEW: run state, routers, artefacts, in-memory store)   [P0-2, done]
  policy.rs        (NEW: authorizer, breakers, cmd/mutation, classifiers)   [P0-6, done]
  gates.rs         (seal/normalize/validate)                                [P0-3]
  runner.rs        (copied-workspace test runner)                           [P0-4]
  ontology.rs      (registry, slice, validator)                            [P1-2]
  context.rs       (broker, FTS5, T1 cache)                                [P1-1]
  store.rs         (SQLite runs/approvals/seals/spans)                      [P0-5]
  scenarios.rs     (fake-provider scripts)                                  [P0-1]
src/controllers/
  chat.rs (existing)  runs.rs (runs, decisions, trace, cost, lineage)       [P0-2/3/4]
config/  agents.yaml  policy.yaml  pricing.yaml  ontology/v1.yaml  scenarios/*.yaml
examples/fixture-happy/   (mini crate with sealed red tests)                [P0-4]
```

New deps (keep the build light): `sha2` (**added** this branch), `rusqlite` (bundled — **blocked
in this sandbox**: not in `Cargo.lock`, no crates.io access; add in a network-enabled build).
Only later if justified: projection crates for real OTel export, `rmcp`, `sqlite-vec` — note
`rmcp` and the `opentelemetry*` stack are already in `Cargo.lock` (verified), so they need no new
resolution.

---

## 6. Cross-cutting notes

- **Keep what is already right:** text-only model rendering (`assets/app.js:118`), credentials
  never exposed by `/api/config`, per-conversation isolation, provider-neutral Rig usage, vendored
  minimal Rig build.
- Thresholds (breaker limits, CR caps, budgets) must live in `config/policy.yaml`, never as
  constants — half the simulation story is a human tuning them at a gate and watching routing change.
- One `run_id` should thread through every span, approval, seal, and action from day one (the
  diagram's `thread_id`); retrofitting correlation later is painful.

---

## 7. Status of this branch (final)

- `RIMORA-SIMULATION-REVIEW.md` — this unified plan (v3, final).
- `RIMORA-PEER-REVIEWS.md` — permanent record of **both peer reviews**: Review A digest + all
  claims adopted, Review B **verbatim** with the `Cargo.lock` verification evidence and
  claim-by-claim dispositions, plus the agree/diverge analysis.
- `src/services/model.rs` — `ChatModel` trait + scripted `FakeModel` (offline simulation provider, P0-1).
- `src/services/workflow.rs` — `WorkflowRun` state machine, gate routers (P0-2 logic), in-memory
  `RunStore`, in-memory approval ledger (`ApprovalRecord`, W1 columns), `RunView`.
- `src/services/policy.rs` — `Authorizer` (RBAC), breaker thresholds + routing, `MutationPolicy`/
  `CmdPolicy`, defect classifier (P0-6).
- `src/services/seal.rs` — SHA-256 seal service + `TamperGuard` over canonical artifact sets
  (P0-4 hashing half; deterministic, order-invariant, tamper-detecting). Uses `sha2`, promoted to a
  direct dependency (it was already in `Cargo.lock` transitively — correction adopted from the
  second peer review).
- `src/services/ledger.rs` — tamper-evident approval ledger: append-only `LedgerRecord`s chained by
  SHA-256 (`prev_hash` → `hash`), `verify_chain()` detects any edit/insert/remove/reorder. Signing
  crates (`ed25519`, `hmac`) are **not** in the lockfile, so the chain hash stands in for `sig`.
- `src/services/tenancy.rs` — tenant scoping (second-review P0-1): `TenantContext` (simulated auth
  headers `X-Tenant`/`X-Actor`/`X-Role`) + `TenantRunIndex` ownership reverse index; cross-tenant
  reads are denied and unknown runs are visible to nobody (the simulation stand-in for PG+RLS).
- `src/controllers/runs.rs` — `POST /api/runs`, `GET /api/runs` (tenant-filtered),
  `GET /api/runs/{id}` (tenant-checked, 404 not 403 so ids don't leak),
  `POST /api/runs/{id}/decisions` (router + per-run approval record + hash-chained ledger entry),
  `GET /api/runs/{id}/ledger` (tenant-scoped records + `chain_valid` tamper indicator). Wired into
  `app.rs` routes + `SharedStore` (`RunStore`, `TenantRunIndex`, `Ledger`).
- All new modules carry unit tests (router/breaker/policy/seal/chain/tenancy tests run without
  network or LLM).
- **Done in this pass:** P0-1 (offline model), P0-2 (run state machine + in-memory store + routes),
  P0-6 (policy/breakers/RBAC), in-memory P0-3 (gates + tamper-evident ledger + tenancy), and the
  hashing half of P0-4 (seal + TamperGuard; the red→green fixture runner is still open).
- **Next slices (not yet built):** P0-4 remainder (fixture repo + copied-workspace `cargo test`
  runner wired to `seal::verify_seal`), P0-5 SQLite persistence (`rusqlite` — **blocked in this
  sandbox**, not in `Cargo.lock` and no crates.io access; the stores stay in-memory behind
  swappable types until a network-enabled build), P0-3 hardening (per-gate `Gate*_Norm` validation
  via `policy::Authorizer` on the decision endpoints), P0-7 role agents, P1 RAG/ontology/OTel.
- **Crate availability (verified against `Cargo.lock`, correcting both earlier plans):** already
  locked and now used — `sha2 0.10.9`, `uuid`, `chrono`, `serde`, `tokio`, `axum`; locked and
  available for P1/P3 — `opentelemetry 0.30` / `opentelemetry-otlp 0.30` / `opentelemetry_sdk 0.30`
  / `tracing-opentelemetry 0.31` (P3-1 is low-friction), `rmcp 0.9.1` (P1-2 MCP gateway), `base64`,
  `regex`. **Not** in the lockfile and not reachable here — `rusqlite`, `sqlx`, `sqlite-vec`,
  `ed25519`, `hmac`; treat those as network-enabled-build additions.
- **Caveat:** the sandbox has no `cargo` toolchain, so the new code is written but not yet compiled
  here. Verify with `cargo test` (offline, fake provider) once a toolchain is available.

---

## 8. Frontend layer (vendored rimora)

The upstream [syukri-radius/rimora](https://github.com/syukri-radius/rimora) application — the
Next.js enterprise workspace (LangGraph agents, Drizzle/libSQL, MCP servers, OTel, Python
DeepAgent sidecar + sandbox worker) — is vendored under `frontend/` and is the **frontend layer**
of this repository; the Loco × Rig simulation kernel (`src/`) is the **backend layer**.

- **Boundary:** the backend owns governed workflow state (`/api/runs`, decisions, ledger).
  The frontend reaches it through a relative prefix: `frontend/next.config.ts` proxies
  `/backend/api/:path*` → `LOCO_BACKEND_URL` (default `http://127.0.0.1:5150`), so the browser
  makes no cross-origin or host-specific call.
- **Independence preserved:** rimora keeps its own features/workers/sidecar; the backend serves
  its API with or without the UI. Nothing in the Rust `src/services` core imports the frontend.
- **Provenance:** vendored verbatim (minus `.git`) from the upstream repo; only
  `frontend/next.config.ts` (backend rewrite), `frontend/.env.example` (`LOCO_BACKEND_URL`),
  the root `.gitignore`, and this document were touched. Architecture decisions for the rimora
  app itself live in `frontend/docs/adr/` and `frontend/AGENTS.md`.
- **Unchanged from the roadmap:** the P0 blockers found in the PR-1 architecture review
  (port purity, decision-endpoint authz, poisoned-lock `expect`s) are still open on the backend
  side; the frontend vendoring does not address them.

### Fixes applied after the PR-1 architecture review (all three P0s closed)

- **P0-1 port purity** — `ChatModel` no longer imports `rig`: the port carries the domain-owned
  `Turn`/`TurnRole` value objects (`src/services/model.rs`); Rig types are translated inside
  adapters at the edge. `scripts/check_boundaries.sh` enforces this mechanically (6 core
  modules must stay framework-free; currently green).
- **P0-2 decision authz + legality + idempotency** — the decision endpoint parses the
  `X-Role` header into a typed `policy::Role` (`parse_role`) and checks `Action::ApproveGate`
  via the `Authorizer` (`403` + stable refusal code, e.g. `role_not_permitted`; Designer/Coder
  are denied by the default policy). `workflow::apply_gate_decision` is now the **guarded**
  entry point: terminal runs are sealed (`run_closed`), gates are decidable only in their
  allowed phases (`out_of_phase` — makes out-of-order decisions impossible and seals a gate
  after a phase-moving approval while still permitting the chart's REVISE loop), and identical
  re-posts are `AlreadyApplied` no-ops with no second ledger record. The request body's `role`
  field was removed — identity claims come from headers only. Six new guard tests in
  `workflow.rs`, two in `policy.rs`.
- **P0-3 poisoning panics** — all six lock `expect`s in `ledger.rs`/`tenancy.rs` now recover
  via `PoisonError::into_inner` instead of panicking on request paths.
- **P1-1 use-case extraction** — decision orchestration moved out of the HTTP handler into
  `services/gates.rs::submit_decision`: tenant check → RBAC → guarded transition → approval
  record → ledger append in one typed flow (`DecisionContext` in, `DecisionOutcome` or
  `DecisionFailure::{NotFound,NotPermitted,Illegal}` out). Rig tools, workers, and CLI must
  call this use case, making authorization bypass **structurally impossible** rather than a
  convention; the controller now only parses transport input and maps failures to
  404/403/409. Four orchestration tests (deny-before-mutation, cross-tenant 404,
  out-of-phase 409, replay no-op with a single ledger record).
- **P1-2 domain error taxonomy** — the completion port now returns the domain-owned
  `ModelError` (`NotConfigured` / `Transient{retryable}` / `InvalidOutput` /
  `ContextWindowExceeded`, with stable `code()` and `retryable()` for the breaker counters);
  the Rig adapter module maps `AiError → ModelError` at the edge (`ai.rs`), so the port
  depends only on domain types.
- **Boundary lint extended** — `scripts/check_boundaries.sh` now covers all **7 core modules**
  (incl. `gates.rs`); currently green.
- **Still open:** timeout/budget envelope on the port (dormant until a live adapter is
  wired), tracing/span instrumentation, P0-4 fixture runner, P0-5 SQLite persistence.
  41 offline unit tests total (39 kernel + 2 pre-existing); `cargo test` remains the first
  action in a network-enabled environment.

## 9. Second backend API (deployment modes)

Positioning (per the owner's intent): the Rust Loco × Rig kernel is a **second backend API**
that the same frontend can be pointed at, for customers who want a high-grade, small-memory
Rust deployment:

- **Mode A — rimora full stack (default):** rimora's own Next.js backend (LangGraph,
  Drizzle/libSQL) serves UI and data.
- **Mode B — lightweight Rust backend:** `LOCO_BACKEND_URL` points the frontend proxy at this
  kernel: a single small Rust binary, no ORM, no external database process. All state is
  in-process until P0-5 (SQLite) lands, so restart durability is a known, documented Mode B
  limitation today.
- Both modes serve the same `/api/runs` contract; the frontend depends only on the relative
  `/backend/api/*` prefix, so switching is configuration, not code.
