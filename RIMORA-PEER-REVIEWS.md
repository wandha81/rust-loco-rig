# RIMORA v1.4 — Peer Review Record (both peer reviews, with dispositions)

> **Provenance.** Three inputs shaped the plan for turning `rust-loco-rig` into a RIMORA v1.4
> simulation harness: (1) the *initial review* (architecture gap + "simulate in Rust" strategy,
> written in-session), (2) **Peer Review A** (translation-first review, received mid-session with
> the directive "wire up your review with this peer review"), and (3) **Peer Review B**
> (roadmap-restructure + crate-availability review, received after the M0 kernel was
> implemented). This file is the permanent record of the **two peer reviews**:
> a faithful digest + disposition of Review A, the **verbatim text** of Review B, the
> `Cargo.lock` verification evidence, and the agree/diverge analysis. The single authoritative
> merged plan is [`RIMORA-SIMULATION-REVIEW.md`](RIMORA-SIMULATION-REVIEW.md) (v3, final).

---

## 1. Peer Review A — "Translation-first" review

**Form and directive.** A detailed written review delivered during the working session. The user
instructed that it be wired together with the initial review into **one** authoritative plan
rather than two competing documents.

**Fidelity note.** No verbatim copy of Review A exists in the session archive; the digest below
is reconstructed from the merge work. Its authoritative rendering is **§1–§6 of
`RIMORA-SIMULATION-REVIEW.md`**, which were written *as* the merge of this review.

### 1.1 Key claims and directives

- **A1 · Core thesis.** The repo is a stateless single-agent chat box; the RIMORA diagram is a
  *governed, durable, interruptible state graph* with sealed artifacts, breaker counters, an
  approval ledger, ontology/RAG planes, and OTel observability. The highest-value work is the
  **workflow engine and its governance primitives**, not more prompt engineering.
- **A2 · Simulation strategy.** Do **not** port the diagram literally (it is drawn for LangGraph +
  Next.js + Postgres). Implement its *simulation-relevant semantics* in this Rust stack so the
  **observable behaviour** matches; acceptance criteria: simulate in Rust, produce observable
  simulation behaviour, preserve good properties (text-only UI render, no credential leakage via
  `/api/config`).
- **A3 · Concrete translation table.** LangGraph StateGraph + checkpointer → explicit
  `WorkflowRun` state machine + checkpoint rows; `interrupt() → ApprovalLedger` →
  `WaitingForGate` status + decisions endpoint; Supervisor service → deterministic briefing
  module; Policy-as-Code → pure functions fed by `config/policy.yaml`; MCP gateway → Rig `Tool`
  impls behind a per-phase allowlist trait; ontology plane → versioned YAML + slice filter;
  T0–T4 memory tiers → SQLite/in-memory/flag equivalents; OTel BFF → `tracing` spans with
  `rimora.*` attrs + SQLite span store + JSON endpoints; sandbox runner → `tokio::process` on a
  **copied fixture repo**, allowlisted argv, timeout, no network.
- **A4 · Evidence table.** File-and-line citations of the current state: exactly one agent with a
  hardcoded preamble and `max_tokens(1024)`; token usage discarded; no tools attached; no
  workflow; in-memory-only conversations; per-conversation lock **held across the LLM call**; no
  auth/RBAC; errors flattened to `String`; empty worker/task stubs; 2 trivial tests; vendored
  Rig trimmed to OpenAI+Ollama with tool/pipeline/vector-store code present.
- **A5 · Capability map.** ~24 diagram elements mapped to "today" and a "first concrete step"
  (intake → charter, gates → decisions endpoint, seals → `sha2` over canonical bytes, red/green
  → fixture runner, defect router → 4-way enum, etc.).
- **A6 · Ranked priorities P0/P1/P2 with explicit deferrals.** P0 = fake provider, run state
  machine, gates+ledger, seals+fixture runner, SQLite persistence, policy-as-code; P1 = FTS5
  broker, ontology slices, Rig tools behind gateway, usage-bearing observability, sim UI, product
  tests; **defer**: S5 ops loop, self-evolving ontology, EvalFeed auto-tuning, Next.js BFF,
  OTLP ingest, AgentPrism, Postgres+RLS, signed seals, PII vault, non-functional QA.
- **A7 · Build order + additive module layout.** Seven-step first vertical slice (fake model →
  run/routers → gates/ledger → policy/breakers → seals/runner → SQLite → P1 layer); additions
  only under `src/services/` + `src/controllers/runs.rs`; config files
  (`agents.yaml`, `policy.yaml`, `pricing.yaml`, `ontology/v1.yaml`, `scenarios/*.yaml`);
  `examples/fixture-happy/` mini crate.
- **A8 · Cross-cutting invariants.** Keep what is already right (text-only model rendering,
  credentials never exposed by `/api/config`, per-conversation isolation, provider-neutral Rig,
  vendored minimal Rig); thresholds live in **config data, never constants**; one `run_id`
  threads through every span/approval/seal/action from day one.
- **A9 · Dependency plan.** New deps kept light: `sha2`, `rusqlite` (bundled); `rmcp` /
  `sqlite-vec` / OTel export only if later justified.

### 1.2 Disposition of Review A

| # | Verdict | Where it landed |
|---|---|---|
| A1 | **Adopted** — thesis of the whole plan | Unified §0, §2 |
| A2 | **Adopted** — core strategy; both reviews agree | Unified §1 preamble |
| A3 | **Adopted** — table used nearly verbatim | Unified §1 |
| A4 | **Adopted** — merged with initial-review evidence | Unified §2 |
| A5 | **Adopted** | Unified §3 |
| A6 | **Adopted** — incl. the explicit P2 deferral list | Unified §4 |
| A7 | **Adopted** — build order + additive layout kept | Unified §5 |
| A8 | **Adopted** | Unified §6 |
| A9 | **Adopted, then corrected by Review B** — `sha2` was already locked (only needed promotion to a direct dependency); `rusqlite` is not locked and unreachable offline | Unified §5, §7 |

Nothing in Review A was rejected. The only substantive later correction to its content was the
crate-availability audit from Review B (A9 above).

---

## 2. Peer Review B — "Roadmap + crate availability" review

Received after the M0 kernel was implemented, with the question *"Check whether this second peer
review has something important"*. Reproduced **verbatim** below (markdown source).

### 2.1 Verbatim text

````markdown
# RIMORA v1.4 — Simulation Roadmap for `rust-loco-rig`

Purpose: turn the current Loco × Rig chat scaffold into a runnable **simulation harness** for the
Enterprise Multi-Agent SDLC AI Assistant workflow (`RIMORA-v1.4-Unified-Ontology-TDD-RAG-StateGraph-OTelBff`).

This is a design review, not a build log. It maps the workflow's constructs to concrete modules,
schema, endpoints, and acceptance tests, in priority order.

---

## 1. Current state (what actually exists)

| Area | Reality |
|---|---|
| Web layer | Loco 1.4.0, `axum` 0.8, routes in `src/controllers/chat.rs` |
| AI | One `AiService` enum (`OpenAi` / `Ollama`), one shared `Agent`, one preamble, direct provider call |
| State | `ConversationStore` = `Arc<RwLock<HashMap<id, Conversation>>>`; **in-memory only**, lost on restart |
| Multi-tenancy | None |
| Auth / RBAC | None |
| Workflow / phases / gates | None — a single chat loop |
| Persistence / DB | None (`default-features = false`, no `sqlx`/`rusqlite` in `Cargo.lock`) |
| Ontology / RAG / TDD contracts | None |
| Observability | `tracing-subscriber` only; no OTel spans, no token/cost accounting |
| Tests | 2 trivial unit tests; no `tests/` dir, no CI |
| Already in `Cargo.lock` (free to use) | `opentelemetry` 0.30, `opentelemetry-otlp` 0.30, `opentelemetry_sdk` 0.30, `tracing-opentelemetry` 0.31, `rmcp` 0.9.1, `sha2` 0.10.9, `uuid`, `base64`, `regex` |

**Core gap:** the chart is a *governed, durable, interruptible state graph* with sealed artifacts,
breaker counters, an approval ledger, ontology/RAG planes, and OTel observability. The repo today is
a stateless chat box. The highest-value work is therefore **the workflow engine and its governance
primitives**, not more prompt engineering.

**Constraint to flag:** this sandbox has no `cargo` and no `crates.io` access, so nothing below was
compiled/verified here. Treat crate additions as requiring a network-enabled build environment.

---

## 2. Priority improvements

Priority key: **P0** = prerequisite for everything; **P1** = core governed loop; **P2** = intelligence;
**P3** = ops/observability/simulation.

### P0-1 · Durable, tenant-scoped storage layer
**Why:** every chart construct (T0b, ApprovalLedger, seals, breaker counters, T2/T3/T4, replay)
assumes durable, queryable state. The in-memory map cannot support a simulation, and restarting
mid-scenario would erase the run.
**Build:** `src/storage/{db.rs,models.rs,migrations/}` — SQLite pool (file or `DATABASE_URL`), one
migration per table. Seed schema:
`tenants, users, roles, user_roles, threads, messages, phases, gates, approvals, seals,
breaker_counters, ont_versions, ont_types, ont_edges, artifacts, rtm_nodes, test_links,
commit_edges, chunks, spans, scenarios, runs, events`.
**Acceptance:** restart preserves a thread; `SELECT`s are tenant-scoped by default; migration is
idempotent; a tenant cannot read another tenant's thread (tested).

### P0-2 · Workflow state-graph engine with HITL interrupts and checkpoints (T0a)
**Why:** the spine of the chart — `PH01→PH08`, `Gate*_HITL`, `interrupt()`, `DocSeal*`, `HoldRisk`,
`ClosedCancelled/ClosedDone`, and the separate ops loop. Without an explicit machine, "phases" are
just chat messages.
**Build:** `src/workflow/` with `Phase` enum (`PH01..PH08` + `Ops`), `Transition`, `WorkflowEngine`,
`Checkpoint` (thread_id, node outputs, interrupt payload), and a `resume()` path. Persist state on
every transition; `interrupt()` writes a `GateState` row and returns control to the caller.
**Acceptance:** deterministic transition table; a gate can be interrupted and resumed after restart
with no lost state; illegal transitions are rejected; the ops workflow runs as an independent
long-running process, not inline with delivery.

### P0-3 · Approval ledger + Policy-as-Code + RBAC (W1, PolicyEng, `Authorizer.can()`)
**Why:** the chart's trust boundary. `ApprovalLedger` carries `gate_id, thread_id, checkpoint_id,
approver, role, decision, artifact_hashes, ont_version, sig`; every `Gate*_Norm` node validates via
policy-as-code. The repo has zero authorization today.
**Build:** `src/governance/{ledger.rs,policy.rs,rbac.rs}`. Append-only `approvals` table; sign each
record (ed25519/HMAC) over the hash chain; `PolicyEngine::evaluate(request) -> Allow | Deny(reason_code)`;
roles Sponsor/PMO/DesignLead/QALead/Coder/Ops; `Authorizer.can(subject, action, resource)`.
**Acceptance:** every gate decision is recorded with artifact hashes and ont version; a deny returns
a stable reason code; RBAC is enforced on every mutating endpoint; tampering with a ledger row breaks
the signature.

### P0-4 · Seal service + breaker counters + budget guards (T0b)
**Why:** the "physics" of the simulation: `test_suite_sha256`, `ont_v`, `seal_status`
(`SEALED/WAIVED/STALE`), `DocSeal*`, and all the `*Breaker` nodes (`1-2 → retry`, `3 → supervisor`,
`4+ → Hold`, `max_cr_per_release`, `max_cr_per_30d`).
**Build:** `SealService` (SHA-256 over artifacts + ontology + tests, supersede/tombstone),
`BreakerRegistry` (persisted counters, thresholds, idempotent increments), `BudgetGuard`.
**Acceptance:** editing a sealed test/ontology file is denied and increments the counter; reaching
threshold routes to supervisor then Hold; counters survive restart; CR caps reject the (n+1)th change.

### P1-1 · Supervisor service with 5 isolated invocation contexts
**Why:** the chart's `Consolidated Supervisor Service` with isolated contexts `S1|S2|S3|S4|S5`.
Today one `AiService` shares a single preamble across all work — cross-phase prompt/tool bleed.
**Build:** `src/agents/supervisor.rs` constructing per-phase contexts (preamble, tool allowlist,
token budget, RAG slice, ontology slice) and exposing one consolidated entry point.
**Acceptance:** a S4 context cannot see S1/S5 tools or prompts; per-context token accounting is
attributed correctly; contexts are constructible without a live provider (for simulation).

### P1-2 · Multi-agent roster + MCP tool gateway with per-phase allowlists
**Why:** `RepoExplorer`, `Coder`, `QA Lead`, `Design Lead`, `Ontology Binder`, `Ops` are distinct
roles; `McpGateway` enforces "tool allowlists per phase"; `ActionValidator` gates typed actions.
**Build:** `src/agents/roster.rs` + `src/agents/tools/`; expose tools via `rmcp` (already in the
lockfile); `McpGateway` filters by `(phase, role)`; every call emits a typed action request.
**Acceptance:** a Coder cannot invoke ontology-write or shell tools; unknown tool → refusal reason
code; all tool calls traced.

### P1-3 · TDD contract authority: RTM, `test_suite_sha256`, red baseline, tamper guard
**Why:** the chart's central trust mechanism — `TddSpec` (acceptance, schemas, repro suite, SHA-256),
`RedGate`, `TamperGuard`, `MutationPolicy`, and `RTM → Test IDs`.
**Build:** `src/tdd/{contract.rs,rtm.rs,redgreen.rs}`; `TddContract` with a computed suite hash;
red-baseline verification before coding; hash re-check after coding (`TamperGuard`); RTM graph
linking requirement → test → commit → ont → PIR.
**Acceptance:** a "false green" (test edited to pass) is detected via hash mismatch; a protected edit
is denied and routed to `MutationPolicy`; RTM coverage gaps block `Gate3`.

### P1-4 · Defect classifier + routing
**Why:** `DefectClassify` (code | ontology | design | contract) and `DefectBreaker` route failures to
`PH04` / `OntologyEvo` / `PH03` / `Gate2`, with `3+ → Hold`.
**Build:** classifier (rules + optional LLM assist) writing a `defect` record and a routing decision.
**Acceptance:** each class routes to the correct node; unknown class escalates to human; 3+ defects
in a thread → `HoldRisk`.

### P2-1 · Ontology plane (registry vN, typed action validator, slice compiler, evolution loop)
**Why:** `OntRegistry`, `ActionValidator`, `SliceCompiler`, `OntologyEvo`, `OntBreaker`. This is what
makes the assistant "enterprise" rather than a prompt wrapper — scoped subgraphs and tools per
phase/role, with versioned, hash-addressed snapshots.
**Build:** `src/ontology/{registry.rs,validator.rs,slice.rs,evolution.rs}`; versioned snapshots in
`ont_versions`; typed actions with preconditions, RBAC, field guards, refusal reason codes; slice
compiler emitting a scoped tool set + its `slice_hash`; evolution loop proposing deltas with
parent-vs-candidate evaluation.
**Acceptance:** action allowed/denied with reason; slice hash differs per role/phase; a candidate
ontology delta requires `Gate2` approval before promotion; drift 3+ → `HoldRisk`.

### P2-2 · Context Broker + hybrid RAG + GraphRAG lineage (W5)
**Why:** `CtxBroker` (RBAC pre-filter + budget + query classifier), `HybridRerank` (BM25 + sqlite-vec
+ RRF), `GraphQuery` (recursive CTEs over T3: Req → Test → Commit → Ont → PIR).
**Build:** `src/rag/{broker.rs,retrieve.rs,lineage.rs}`; tenant-scoped `chunks` with FTS5 + a vector
column; query classifier `lineage | semantic | ontology | both`; RRF fusion; recursive CTE lineage.
**Acceptance:** retrieval is tenant-filtered before ranking; a lineage query returns the full chain;
slice-miss and cache-hit metrics are recorded.

### P2-3 · Tiered memory + seal ingest/invalidator (T0–T4)
**Why:** `T0a` checkpoint, `T0b` governance state, `T1` thread working set, `T2` tenant index, `T3`
lineage/ontology, `T4` cold archive/tombstones; `SealIngest` does SHA-256 + supersede/tombstone with
shadow-db swap on bulk.
**Build:** `src/rag/memory.rs` + `src/rag/ingest.rs`; explicit TTL/eviction for T1; tombstone table;
bulk invalidation via shadow copy + swap.
**Acceptance:** superseded docs are never retrieved; tombstoned entries excluded; T4 cold fallback
works; bulk invalidation is atomic.

### P2-4 · Model Gateway / token interceptor
**Why:** `ModelGw` (D4) is the single egress: PII redaction, surrogate token vault, token accounting,
cost attribution, routing/fallback/cache, prompt compression. Today `AiService` calls the provider
directly with no accounting and no redaction — a security and FinOps hole.
**Build:** `src/agents/gateway.rs` wrapping all provider calls; redact then log hashes only; vault
maps surrogate ↔ real tokens; pricing table → `rimora.cost_usd`.
**Acceptance:** no raw prompt/response leaves the gateway; every call has usage + cost + phase
attribution; fallback provider works; redaction is tested against sample PII.

### P3-1 · OTel-native observability (D1–D8)
**Why:** the chart's entire observability plane; `opentelemetry`/`otlp`/`tracing-opentelemetry` are
already in `Cargo.lock`, so this is low-friction.
**Build:** `src/observe/{otel.rs,cost.rs,dash.rs}`; single SDK provider in `app.rs`; GenAI semconv +
`rimora.*` + `ont.*` attributes; `GenAiSpanProcessor` (OpenInference dual-write); `TokenCostProcessor`;
`SqliteSpanStore` (append-only); `POST /api/otel/v1/traces`; aggregate queries for CostByPhase,
ModelMix, SliceMiss, CacheHitRate, BreakerFreq; eval/replay feed proposing policy/ont/breaker changes.
**Acceptance:** every LLM call yields a span with `gen_ai.usage.*` and `rimora.cost_usd`; OTLP ingest
persists; dashboards query SQL aggregates; no prompt/response content in spans (only hashes + IDs).

### P3-2 · Live ops workflow (PH06/PH07)
**Why:** `LiveOps`, `Monitor`, `EventClass`, `TuningBreaker`, `IncTriage`, `RollbackEval`,
`EmergGate`, `PIR`, `ChangeGate`, `CRBreaker`. A separate long-running loop, not part of delivery.
**Build:** `src/ops/{workflow.rs,incident.rs,change.rs}`; telemetry ingest (synthetic or real), SLO
evaluation, event/change classification, incident triage, rollback-to-sealed-release path, PIR
backfill with mandatory regression + ont delta, CR budget guard.
**Acceptance:** an outage scenario reaches rollback or hotfix; hotfix re-enters PH04 with a repro test
ID; CR caps enforced; ops loop isolated from delivery loop.

### P3-3 · Simulation harness / digital twin + replay/eval
**Why:** this is the point of the request — *simulating* the enterprise assistant. Needs deterministic
scenarios, not live LLM calls, to be reproducible and CI-friendly.
**Build:** `src/sim/{harness.rs,replay.rs,scenarios/}`; seeded faults (flake, tamper, ont drift,
budget overrun, outage, false green); synthetic agents plus a real-LLM mode; scenario registry;
replay of recorded traces; a `runs`/`events` table capturing the full trace.
**Acceptance:** `POST /api/sim/scenarios/{name}/run` executes end-to-end and returns a trace + ledger +
dashboard snapshot; replay reproduces the same outcome from the same seed; scenario suite runs in CI.

### P3-4 · Workflow console UI (replace the single chat box)
**Why:** the chart is a visual workflow; a chat box cannot show phase state, gate interrupts,
approvals, breaker counters, RTM/lineage, or cost dashboards.
**Build:** extend `assets/` (or a small SPA) with: rendered phase/gate graph, gate approve/revise/hold
actions, ledger view, RTM + lineage view, breaker counters, trace view, cost/ont dashboards, sim
runner. Keep it served by Loco/static assets.
**Acceptance:** an approver can act on a gate from the UI and the backend state advances; UI state
matches backend after reload.

### P3-5 · Testing, CI, and security hardening
**Why:** 2 unit tests today; governance code is unforgiving of regressions.
**Build:** `tests/` integration suite — seal/hash invariants, breaker thresholds (property tests),
gate resume-after-restart, tenant isolation, RBAC deny paths, tamper detection, replay determinism;
CI workflow; secrets management (no raw keys in `/api/config` or logs), input validation beyond
length, rate limiting, audit logging.
**Acceptance:** `cargo test` covers governance invariants; CI runs on push; no credential appears in
any response or log.

---

## 3. If you only do five

1. **P0-1 storage + P0-2 workflow engine/checkpoints** — the durable state graph is the simulation's
   backbone; without it nothing else is reproducible.
2. **P0-3 ledger + policy/RBAC + P0-4 seals/breakers** — the governance "physics" (hash-linked
   approvals, sealed artifacts, loop guards) that makes it an *enterprise* simulation rather than a
   demo.
3. **P1-1/P1-2 supervisor contexts + MCP tool allowlists + agent roster** — turns one chat agent into
   the multi-agent cast with phase-scoped capabilities.
4. **P3-3 simulation harness** — deterministic scenarios + replay; this is the actual deliverable that
   lets you run and evaluate the workflow.
5. **P3-1 OTel + cost/dashboards** — the feedback signal for every scenario run, and the only way to
   tune breakers/policies/ontology with evidence.

---

## 4. Proposed module layout

```
src/
  storage/        db.rs, models.rs, migrations/
  workflow/       mod.rs, state.rs, gates.rs, breaker.rs, seal.rs
  governance/     ledger.rs, policy.rs, rbac.rs
  agents/         supervisor.rs, roster.rs, gateway.rs, tools/
  tdd/            contract.rs, rtm.rs, redgreen.rs
  ontology/       registry.rs, validator.rs, slice.rs, evolution.rs
  rag/            broker.rs, retrieve.rs, lineage.rs, memory.rs, ingest.rs
  ops/            workflow.rs, incident.rs, change.rs
  observe/        otel.rs, cost.rs, dash.rs
  sim/            harness.rs, replay.rs, scenarios/
  controllers/    chat.rs (legacy) + workflows.rs, gates.rs, sim.rs, dashboards.rs
  assets/         index.html + workflow console
```

New endpoints (alongside the existing chat API):
`POST /api/workflows`, `GET /api/workflows/{id}`, `POST /api/workflows/{id}/advance`,
`POST /api/gates/{id}/{approve|revise|hold|reject}`, `GET /api/ledger?thread_id=`,
`GET /api/rtm/{thread_id}`, `GET /api/lineage/{req_id}`, `GET /api/traces/{thread_id}`,
`GET /api/dashboards/cost`, `POST /api/sim/scenarios/{name}/run`, `GET /api/sim/runs/{id}`.

---

## 5. Sequencing

- **Wave 0 (foundation, no LLM needed):** P0-1 → P0-2 → P0-4 → P0-3. Deliverable: a deterministic,
  DB-backed state machine with interruptible gates, seals, breakers, and signed approvals. This alone
  is a credible "RIMORA kernel".
- **Wave 1 (agents + TDD):** P1-1 → P1-2 → P1-3 → P1-4. Deliverable: the multi-agent cast with
  phase-scoped tools and a tamper-proof TDD contract.
- **Wave 2 (intelligence):** P2-1 → P2-2 → P2-3 → P2-4. Deliverable: ontology-governed RAG with a
  single controlled model egress.
- **Wave 3 (ops/observe/sim):** P3-1 → P3-2 → P3-3 → P3-4 → P3-5. Deliverable: a runnable, observable,
  replayable simulation of the full workflow.

---

## 6. First concrete PR

**Scope:** P0-1 + P0-2 minimal slice.
- Add SQLite storage + migrations (`threads`, `messages`, `phases`, `gates`, `checkpoints`).
- Add `Phase`/`Transition`/`WorkflowEngine` with `interrupt()`/`resume()`.
- Replace `ConversationStore`'s map with the DB repository (keep the chat API shape stable).
- Tests: transition validity, interrupt/resume, restart durability, tenant isolation.

That PR is small, verifiable, and unlocks every subsequent item.

---

## 7. Risks and trade-offs

- **Stack mismatch:** the chart names *LangGraph Checkpointer* and a *Next.js BFF* (AgentPrism,
  OpenInference). This repo is Rust/Loco. Recommendation: implement Rust-native equivalents
  (checkpoint table + `tracing-opentelemetry` OTLP) and keep one codebase; only add a Next.js BFF if
  the AgentPrism/OpenInference UI is a hard requirement.
- **SQLite POC vs PG+RLS:** the chart itself says "SQLite POC; PG+RLS prod". Build the storage layer
  behind a repository trait so the POC can be swapped for PG+RLS later without touching workflow code.
- **Offline build:** no `crates.io` here; `sqlite-vec`, `sqlx`/`rusqlite`, and signing crates are not in
  `Cargo.lock`. Prefer what is already locked (`opentelemetry*`, `rmcp`, `sha2`, `uuid`, `base64`) and
  add the rest in a network-enabled environment.
- **Scope control:** the chart is large. Ship Wave 0 as a vertical slice and resist building the whole
  ontology/RAG plane before the state machine and simulation harness exist.
````

### 2.2 Verification against `Cargo.lock` (evidence)

Every availability claim in Review B was checked with
`grep -c '^name = "<crate>"' Cargo.lock` before being acted on:

| Crate | Locked? | Review B claim | Consequence taken |
|---|---|---|---|
| `sha2` 0.10.9 | ✅ 1 | "free to use" | **Correct** — promoted to direct dep in `Cargo.toml`; enabled real seals (`seal.rs`) now instead of deferring |
| `opentelemetry` / `-otlp` / `_sdk` 0.30 | ✅ 1 each | "free to use" | **Correct** — P3-1 observability is low-friction (P1 later) |
| `tracing-opentelemetry` 0.31 | ✅ 1 | "free to use" | **Correct** |
| `rmcp` 0.9.1 | ✅ 1 | "free to use" | **Correct** — MCP gateway feasible without new resolution (P1) |
| `uuid` / `base64` / `regex` | ✅ 1–2 | "free to use" | **Correct** |
| `rusqlite` | ❌ 0 | "not in lock, add in network env" | **Correct** — **P0-5 SQLite persistence is blocked in this sandbox**; stores stay in-memory behind swappable types |
| `sqlx` / `sqlite-vec` | ❌ 0 | "not in lock" | **Correct** — deferred |
| `ed25519` / `hmac` | ❌ 0 | "signing crates not in lock" | **Correct** — ledger integrity implemented as a **SHA-256 hash chain** instead of signatures |

The audit **corrected the earlier plans**: the initial review's "only dependencies already in
`Cargo.toml`; no new crates until P0-4/P0-5" understated what was already usable
(`sha2`/`otel*`/`rmcp` were locked transitively), and its P0-5 assumption (just add `rusqlite`)
ignored the offline constraint. Both corrections are recorded in §7 of the unified plan.

### 2.3 Disposition of Review B

| # | Claim / directive | Verdict | Where it landed |
|---|---|---|---|
| B1 | Crate-availability audit (`sha2`, `otel*`, `rmcp`, `base64`, `regex` locked; `rusqlite`/`sqlx`/`sqlite-vec`/signing crates not) | **Adopted — verified true** and used to correct both earlier plans | Unified §7 crate table; `Cargo.toml`; `ledger.rs` design |
| B2 | Multi-tenancy as a P0 foundation (tenant-scoped reads; "a tenant cannot read another tenant's data — tested") | **Adopted** — absent from Review A and the initial review | `tenancy.rs` (3 tests); tenant-scoped routes; 404-not-403 policy |
| B3 | Ledger tamper-evidence (sign each record over the hash chain; tampering with a row must be detectable) | **Adopted with substitution** — `ed25519`/`hmac` unavailable, so integrity = SHA-256 `prev_hash→hash` chain + `verify_chain()` (same observable guarantee) | `ledger.rs` (4 tests); `/api/runs/{id}/ledger` returns `chain_valid` |
| B4 | Seal service: SHA-256 over artifacts + ontology + tests; editing a sealed file must be detectable ("false green") | **Adopted** (already partially planned; now real) | `seal.rs` (2 tests, deterministic + tamper-detecting) |
| B5 | Workflow engine with `interrupt()`/`resume()` and checkpoints; restart must not lose a gate | **Adopted in part** — interrupt = `WaitingForGate` + decisions endpoint (done); restart-resume requires persistence (blocked) | `workflow.rs` routers; blocker recorded in §7 |
| B6 | Storage-first ordering (P0-1 durable SQLite layer before everything) | **Rejected for this environment, intent preserved** — `rusqlite` is unreachable offline, so kernel logic was built first behind swappable store types; SQLite becomes the first network-enabled PR | Unified §7 "next slices" |
| B7 | Proposed module tree `src/{storage,workflow,governance,agents,tdd,ontology,rag,ops,observe,sim}` | **Not adopted as layout; content mapped** — the additive `src/services/` tree from Review A was kept (matches Loco conventions and the existing code) | Unified §5 |
| B8 | Endpoint naming `/api/workflows`, `/api/gates/{id}/{decision}`, `/api/ledger` | **Not adopted as naming; equivalent surface shipped** — `/api/runs`, `/api/runs/{id}/decisions`, `/api/runs/{id}/ledger` | `runs.rs` |
| B9 | First concrete PR = SQLite + engine replacing `ConversationStore` | **Substituted** — offline-equivalent first PR: M0 kernel slice (model/workflow/policy/seal/ledger/tenancy + routes) without SQLite | this branch |
| B10 | Risk register (stack mismatch → Rust equivalents; SQLite POC behind repository trait; offline build; scope control) | **Adopted** — consistent with unified §1/§4-P2/§5 | Unified §1, §4, §5 |
| B11 | Acceptance criteria for every item (tamper detection, tenant isolation tested, reason codes, counters survive restart, replay determinism, no credentials in responses/logs) | **Adopted as the standing acceptance bar** for the remaining P0/P1 work | Unified §4/§7; unit tests written to B's isolation/tamper criteria |
| B12 | "Nothing below was compiled/verified — no `cargo` in sandbox" | **Matches our finding**; carried as a standing caveat | Unified §7 caveat |

---

## 3. Where the two peer reviews agree and diverge

**Agreement (identical in both):** the repo is a stateless chat box and the gap is the governed
workflow engine + governance primitives; build Rust equivalents with the same observable
behaviour instead of porting LangGraph/Next.js/Postgres; deterministic offline simulation first;
keep one codebase (no BFF); scope control (vertical slice before the ontology/RAG plane);
`sha2`-based seals; thresholds as config data; `cargo test` offline as the CI gate.

**Divergences and how they were resolved:**

| Topic | Review A | Review B | Resolution in final plan (v3) |
|---|---|---|---|
| Storage order | Kernel logic first, SQLite as P0-5 step 6 | Storage-first (`P0-1`), DB-backed machine | Logic-first **in this sandbox** (SQLite blocked offline); stores swappable so SQLite slots in without touching workflow code — B's repository-trait risk item honoured |
| Ledger integrity | Signing deferred to production hardening (P2) | Sign records (ed25519/HMAC) at P0-3 | Hash chain now (B's tamper-evidence goal, achievable offline); real signatures stay deferred (A's P2) |
| Tenancy | RBAC roles only | Tenant-scoped storage as P0-1 with tested isolation | B adopted: `TenantRunIndex` + tenant-checked routes + tests |
| Module tree | Additive `src/services/` + config YAMLs | Top-level domain dirs (`storage/`, `governance/`, …) | A kept (Loco-conventional, additive-only); B's content mapped onto it |
| Endpoint names | `/api/runs…` | `/api/workflows…`, `/api/gates/{id}/…` | A kept; equivalent surface, cosmetic difference |
| Crate assumptions | Add `sha2` + `rusqlite` as new deps | Audit: `sha2`/`otel*`/`rmcp` already locked; `rusqlite` not | B verified correct by `Cargo.lock` grep; sha2 promoted to direct dep; rusqlite flagged blocked |

---

## 4. Net effect on the final plan

Between the merged v2 and the final v3 of `RIMORA-SIMULATION-REVIEW.md`, Peer Review B produced
these concrete changes:

1. **Crate-availability table** added to §7 (verified against `Cargo.lock`), correcting both
   earlier plans; `sha2` promoted to a direct dependency and used immediately.
2. **`src/services/seal.rs`** — SHA-256 seal service + TamperGuard (B-P0-4), 2 tests.
3. **`src/services/ledger.rs`** — tamper-evident hash-chained approval ledger with `verify_chain()`
   (B-P0-3 acceptance "tampering with a ledger row breaks the signature", substituted to a hash
   chain), 4 tests.
4. **`src/services/tenancy.rs`** — tenant scoping + ownership index (B-P0-1 acceptance "a tenant
   cannot read another tenant's thread — tested"), 3 tests.
5. **Tenant-scoped HTTP surface** — all run endpoints check ownership, cross-tenant reads return
   404 (no id leakage), decisions append chained ledger records, `GET /api/runs/{id}/ledger`
   exposes a `chain_valid` tamper indicator.
6. **P0-5 re-labelled blocked** (not "todo") with the concrete unblock path: add `rusqlite` in a
   network-enabled build, keep the store types swappable.
7. **§0 final verdict rewritten** to state what the branch now delivers and what remains.
