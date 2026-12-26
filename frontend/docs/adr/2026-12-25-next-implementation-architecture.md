# ADR-2026-12-25-01: RIMORA next implementation — hardening & completion programme

**Status:** Approved

**Date:** 2026-12-25

**Branch:** assigned by the implementation session (this ADR is authored on the migration branch; implementation must run on a fresh session branch after CR-20261224T000000Z merges)

**Change request:** [20261225T000000Z-next-implementation-hardening](../change-requests/20261225T000000Z-next-implementation-hardening.md)

**Derived from:** [2026-12-25-next-implementation-backlog.md](../reviews/2026-12-25-next-implementation-backlog.md), itself cross-checked against [2026-12-24-final-review.md](../reviews/2026-12-24-final-review.md)

**Predecessor:** [ADR-2026-12-24-01](./2026-12-24-clean-code-architecture-target.md) (migration target, complete)

## 1. Context and problem

The Clean Code Architecture migration (CR-20261224T000000Z, WP0–WP7) is complete: `src/lib` and
`src/db` are deleted, both legacy ratchets sit at zero (`lint:arch` 0 warnings / 0 errors, size
ceilings empty), tests pass at 233, and the guardrails in `AGENTS.md` freeze that state. The final
architecture review's structural decisions (01–12) are closed or explicitly carried as residuals.

What remains is **not** more folder migration. It is the correctness, security, reliability and
completion work the final review identified as travelling with — but not reducible to — the
restructuring, plus host-side verification the sandbox cannot perform:

- **Unverified production runtime.** The Docker image build/startup and the Playwright e2e suite have
  never been executed (no Docker/browser runtime in the sandbox). Packaging correctness rests on a
  contract test, not on a run image.
- **Session/HTTP hardening gaps (P2).** Password rotation does not deliberately revoke other
  sessions; API authentication can collapse into HTML redirects; presence/tools bodies lack complete
  JSON-shape validation (the streamed bounded reader from slice 3n exists but is not used everywhere).
- **Conditional-capability safety (P1, conditional).** CLI/sandbox execution confinement rests on
  lexical argv checks, which are not per-run filesystem/UID/network isolation; legacy remote
  execution and sandbox routes can report transport success (`ok`, `applied`) for failed work.
  These capabilities are default-off and must stay so until isolation and outcome semantics are fixed.
- **Reliability residuals (P2).** The shared write queue (`platform/db/process-lock.ts`) has no
  bounded acquisition; employee mutation limits are process-local; logging is 159 unstructured
  `console.*` calls with no `platform/logging`; configuration is read ad hoc (252 `process.env`
  references across 97 files) with historical ratchet-exclusion comments.
- **Deferred completion (decision 07).** Tooling engines (orchestrator, direct-run) still sit at the
  infrastructure tier; the application-layer port extraction was recorded as future work in slice 6p,
  and the `ToolExecutionServices` port type still lives in the `src/ai` facade layer.

This ADR decides how that remainder is sequenced, owned and gated. It does not reopen the completed
migration's frozen invariants, which are restated as constraints in §4.

## 2. Decision

Adopt a **phased hardening and completion programme (N0–N6)** under a new change request,
executed in vertical slices under the same protocol as the migration (AGENTS.md §3), in this order:

1. **N0 — Host verification first.** Build and smoke-test the production image (app + workers
   profile + telemetry enabled) and run the Playwright suite on a host that has Docker/browser
   runtimes. Record actual outputs. N0 is evidence collection, not code change; its results gate
   any "production-ready" claim but do not block code slices.
2. **N1 — Session & HTTP hardening in owning features.** Deliberate session revocation on password
   rotation (identity), JSON 401 semantics for protected APIs at the delivery boundary, and complete
   bounded JSON-shape validation using the existing streamed reader — each in its owning slice.
3. **N2 — Conditional-capability safety before any enablement.** OS-level per-run isolation
   (filesystem/UID/network) as the confinement mechanism for sandbox/CLI execution; explicit
   transport-vs-execution outcome semantics for remote/sandbox paths. Capabilities remain
   **default-off**; enablement requires a separate recorded approval (N2.3) after the tests pass.
4. **N3 — Reliability & observability completion.** Bounded queue acquisition in `platform/db`;
   durable (not process-local) mutation limits; a structured, redacted `platform/logging` logger
   adopted subsystem-by-subsystem; a typed `platform/config/env.ts` boundary that owns every
   environment read honestly (no cosmetic relocation, no ratchet-hiding exclusions).
5. **N4 — Tooling/AI completion.** Extract tooling application use cases (submission, approval,
   execution, outcome mapping) behind ports from the infrastructure engines; relocate the
   `ToolExecutionServices` port type to its owning contract home when next touched.
6. **N5 — Maintenance debt on independent scheduling.** Asset payloads, dependency range policy,
   log/404 cleanup, demo-probe visibility, Python-suite locality, editor/Node config.
7. **N6 — Future separate CRs only.** Native Agentic Test Management (fail-closed evidence;
   the external RASQ integration is not expanded) and the recorded `platform/auth` pure-leaf
   relocation — neither is migration debt; neither starts without its own CR.

The frozen invariants of the completed migration carry over unchanged (§4). Every phase lands as
small reversible slices with recorded gates; ratchets may only stay at zero — never grow.

## 3. Reasoning

1. **Verification before claims.** The migration's evidence base is excellent for structure
   (0/0 architecture gate, 233 tests, byte-identical behaviours) but the production artefact — the
   Docker image with workers and telemetry — has never run. A system whose packaging is only
   contract-tested carries unpriced release risk; N0 prices it first, cheaply.
2. **Security correctness precedes capability.** The final review classifies sandbox/CLI confinement
   and remote-execution outcome semantics as P1-conditionals: harmless while default-off, unsafe to
   enable on lexical checks and success-washing result mapping. Sequencing N2 before any enablement
   (with N2.3 as an explicit approval gate) prevents the most dangerous failure mode — a working
   misconfiguration.
3. **Owning-feature slices keep the architecture honest.** Session policy belongs to identity,
   body-validation transport to platform/http consumers in owning server adapters, queue bounds to
   platform/db primitives. Routing each fix through the existing seam/port pattern means hardening
   *strengthens* the boundary model instead of bypassing it under time pressure.
4. **Observability is a platform capability with product policy attached.** Structured logging is
   generic transport (platform/logging) with redaction rules that must never drift per subsystem;
   typed env ownership removes the review's "exclusions that hide metrics" failure mode while
   preserving documented per-call flag semantics (trace-span/VFS flags must not silently cache).
5. **Completion work uses the architecture it completes.** The tooling application-layer extraction
   (decision 07 residual) is ordinary feature work now: ports exist, bindings exist, tests exist.
   Doing it *after* hardening means the new use cases inherit hardened session/outcome semantics.
6. **Debt is scheduled, not smuggled.** The review's P2/P3 maintenance list (GLBs, caret ranges,
   probe visibility…) is real but orthogonal; bundling it into security slices would blur exit
   evidence. Independent scheduling (N5) keeps every slice's acceptance crisp.
7. **Fail-closed evidence is a product invariant, not a folder.** The RASQ lesson — incomplete or
   malformed evidence must never become a passing verdict — is preserved as a standing constraint
   on any future retrieval/verification work (N6), independent of provider choices.

## 4. Constraints carried from the completed migration (non-negotiable)

| # | Constraint | Source |
| --- | --- | --- |
| C1 | Both ratchets stay empty; never add a baseline entry or size ceiling to pass a gate | AGENTS.md §1; `check.mjs` |
| C2 | Cruiser rule set and ESLint budgets (400/300/250/80) are final; weakening needs renegotiation of AGENTS.md | `architecture-freeze` guard tests |
| C3 | Route URLs/params/groups/public JSON contracts frozen unless separately contract-reviewed | CR-20261224 §6, verified byte-identical |
| C4 | Layer rules: shared/domain pure; application ports-only; platform never up-imports; UI never infrastructure; cross-feature only via barrel/`ui/`/narrow `server/*actions` seam | `.dependency-cruiser.cjs` (error rules) |
| C5 | `src/lib`, `src/db`, `@/db*`, `@/lib/*` stay deleted; no forwarders without zero-caller retirement | WP6 guard tests |
| C6 | Conditional CLI/sandbox/sidecar/remote capabilities stay default-off until N2.3 approval | Final review P1-conditionals |
| C7 | RASQ external integration is not expanded; evidence verdicts fail closed | Final review decision 07; CR §2 |

## 5. Architecture visualization

### 5.1 Programme sequence and gates

```mermaid
flowchart LR
    subgraph P0["N0 Host verification"]
        DOCKER["Docker image<br/>build + smoke"] --> E2E["Playwright<br/>e2e run"]
    end
    subgraph P1["N1 Session & HTTP hardening"]
        SESS["identity: revocation<br/>on password rotation"]
        API401["delivery: JSON 401<br/>for protected APIs"]
        BODY["bounded JSON-shape<br/>validation (presence/tools)"]
    end
    subgraph P2["N2 Capability safety"]
        ISO["OS-level per-run isolation<br/>fs / UID / network"]
        OUT["outcome semantics:<br/>transport ≠ execution"]
        GATE{"N2.3 enablement<br/>approval recorded?"}
    end
    subgraph P3["N3 Reliability & observability"]
        QUEUE["bounded queue<br/>platform/db"]
        LOG["platform/logging<br/>structured redacted"]
        ENV["platform/config/env.ts<br/>typed owned reads"]
    end
    subgraph P4["N4 Tooling completion"]
        APP["tooling application<br/>use cases behind ports"]
    end
    P0 --> P1
    P1 --> P2
    P2 --> P3
    P3 --> P4
    ISO --> OUT --> GATE
    GATE -- "no (default)" --> OFF["capabilities stay<br/>default-off"]
    GATE -- "yes, after tests" --> ON["enable per capability"]
    SESS --> BODY
    API401 --> BODY
```

### 5.2 N2 target: isolated execution with honest outcomes

```mermaid
flowchart TB
    REQ["tool/CLI/sandbox request"] --> POL{"policy check<br/>argv lexical screen<br/>(defence in depth only)"}
    POL -- reject --> REFUSE["refused outcome<br/>(explicit, tested)"]
    POL -- pass --> RUN["isolated runner<br/>per-run UID · fs view · network policy"]
    RUN --> OBS{"observed result"}
    OBS -- success --> OK["execution success"]
    OBS -- failure / timeout / cancel --> BAD["execution failure<br/>(never transport-ok)"]
    OK --> MAP["outcome mapper<br/>acceptance ≠ success"]
    BAD --> MAP
    MAP --> RESP["route/orchestrator response<br/>distinguishable outcomes"]
    FLAG["capability flag<br/>default-off"] -. gates .-> RUN
```

### 5.3 N3 target: owned logging and environment boundaries

```mermaid
flowchart LR
    SUB["feature subsystems<br/>(today: 159 console.* calls)"] --> PORT["logger port<br/>(injected)"]
    PORT --> LOG["platform/logging<br/>structured JSON · redaction · trace correlation"]
    LOG --> SINK[("stdout / operator sink")]
    CFG["platform/config/env.ts<br/>typed definitions + validation"] --> SUB
    CFG --> PLAT["platform modules<br/>(owned reads only)"]
    NOTE["252 process.env refs today migrate<br/>per subsystem; per-call flag semantics<br/>preserved where documented"] -.-> SUB
```

## 6. Work-package summary

| WP | Scope | Exit evidence |
| --- | --- | --- |
| N0 | Host verification: image build/smoke, e2e run | Recorded outputs attached to the CR; failures become N1+ slices or disclosures |
| N1 | Session revocation, JSON 401, bounded JSON-shape validation | Contract tests per owning slice; route surface still frozen |
| N2 | OS-level isolation, outcome semantics, enablement gate | Isolation escape tests; outcome matrix tests; N2.3 approval record |
| N3 | Bounded queue, durable limits, structured logging, typed env | Deterministic queue tests; grep gates on `console.*`/`process.env`; log-shape contracts |
| N4 | Tooling application layer; port-type relocation | Existing bound/unbound port tests green; no new cross-layer imports |
| N5 | Maintenance debt (assets, ranges, probes, editor config) | Per-item slice evidence; independent scheduling |
| N6 | Future CRs: native ATM; auth pure-leaf relocation | Separate CRs; RASQ freeze (C7) applies |

## 7. Scope and non-goals

### In scope

- The N0–N5 items above, sliced per the backlog (§3 of the backlog doc) under one CR.
- Host-side verification execution and recording (N0).
- Guard/test additions that pin the new behaviour (revocation, 401 shape, outcome vocabulary,
  queue bounds, logging shape, env ownership).

### Non-goals

- Any change to the completed migration's layer rules, budgets, ratchets, or route surface.
- Enabling any conditional capability (subject of N2.3's separate approval).
- Expanding the external RASQ integration or building the native Agentic Test Management feature (N6).
- Relocating `platform/auth` pure leaves as standalone churn (N6, opportunistic only).
- GitHub Actions or CI adoption (intentionally disabled for this repository).

## 8. Consequences

### Positive consequences

- The production artefact is verified, not assumed; release risk becomes visible and priced.
- The P1-conditional capability risk is retired structurally (isolation + honest outcomes) instead
  of by permanent flag fear.
- Runtime behaviour gains the bounds the review demanded: queued work terminates, logs are
  queryable and redacted, configuration is typed and owned.
- Tooling finishes its target shape (decision 07), making chat/MCP/direct/worker outcome semantics
  provably identical.

### Costs and risks

- N0 needs a Docker-capable host and browser runtime outside the sandbox; scheduling, not code, is the constraint.
- N2 isolation is the largest single work item and the only one needing OS-level expertise; its
  tests (symlink/sequential abuse) must be written against real escapes, not mocks of intent.
- Logging/env migrations touch many files (159 + 252 call sites); done per-subsystem they are
  mechanical, done carelessly they become the cosmetic-relocation failure the review warned against.
- Every slice must resist ratchet growth pressure; the freeze tests make regressions loud.

## 9. Approval gates

Implementation must not start until each applicable gate is recorded:

- [ ] This ADR approved (decisions D1–D8 / §2 accepted).
- [ ] CR-20261225T000000Z approved (scope, work packages, acceptance criteria).
- [ ] N0 host environment confirmed (Docker + browser runtime available; owner named).
- [ ] N2.3 enablement approval — **separate, later**: recorded only after N2.1/N2.2 tests pass;
      until then all conditional capabilities remain default-off (C6).
- [ ] Any route/contract change, if ever proposed, separately contract-reviewed (C3).

## 10. References

- [2026-12-24-final-review.md](../reviews/2026-12-24-final-review.md) — 12 decisions, P1/P2 findings (source evidence)
- [2026-12-25-next-implementation-backlog.md](../reviews/2026-12-25-next-implementation-backlog.md) — completion cross-reference + N0–N6 backlog items
- [CR-20261224T000000Z](../change-requests/20261224T000000Z-clean-code-architecture-migration.md) + [slice ledger](../change-requests/20261224T000000Z-clean-code-architecture-migration-ledger.md) — predecessor programme, completed
- [ADR-2026-12-24-01](./2026-12-24-clean-code-architecture-target.md) — layer target this programme must not violate
- [AGENTS.md](../../AGENTS.md) — frozen invariants and slice protocol (binding on implementation)
