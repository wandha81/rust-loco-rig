# Next implementation backlog — derived from the final architecture review

**Source:** [2026-12-24-final-review.md](./2026-12-24-final-review.md) (12 decisions + priority findings),
cross-checked against the completed migration programme (CR-20261224T000000Z, WP0–WP7, see the
[slice ledger](../change-requests/20261224T000000Z-clean-code-architecture-migration-ledger.md)).

**Programme decision:** [ADR-2026-12-25-01](../adr/2026-12-25-next-implementation-architecture.md) + [CR-20261225T000000Z](../change-requests/20261225T000000Z-next-implementation-hardening.md) (proposed, awaiting approval) · implementation prompt: [arena-implementation-prompt-hardening.md](../architecture/arena-implementation-prompt-hardening.md).

**Reading guide:** §1 proves what the programme already closed, decision by decision, so nothing is
re-planned. §2–§3 are the remaining implementation programme (N0–N5) plus explicitly-future work (N6).
Every item keeps the frozen invariants in [AGENTS.md](../../AGENTS.md): empty ratchets, error rules,
thin handlers, slice protocol with recorded gates.

## 1. Completion cross-reference (final review → programme outcome)

### 1.1 The twelve decisions

| # | Decision (final review) | Status | Evidence / residual |
| --- | --- | --- | --- |
| 01 | Retire `src/lib` by business ownership | ✅ Complete | WP6 slices 6a–6t; `src/lib` deleted at 6t |
| 02 | Executable rules; baseline only shrinks, no new entries | ✅ Complete | 187 → 0 edges (WP7); sizes → 0 (6ah); `check.mjs` rejects new/stale entries |
| 03 | Thin Next.js delivery; chat first vertical slice | ✅ Complete | WP1 chat slice; 6aa handler helpers; route-function budget 80 enforced |
| 04 | Generic UI vs feature UI vs layout | ✅ Complete | WP4 slices 4a–4c; `components/` = `ui/` + `layout/` only |
| 05 | Small `shared`; DTOs owned by features | ✅ Complete | WP4 slices 4d–4q; types hub deleted; 16 pure shared modules |
| 06 | Provider mechanics in `platform/ai`, product logic injected | ✅ Complete* | WP3 3b/3c + WP7 7c/7d; *residual polish → N4 (port-type home, narrow index) |
| 07 | Tooling/prompts/retrieval as product capabilities | ◐ Partial | Operations feature-owned behind ports (3d–3m, 6t) ✅; application-layer extraction deferred (recorded 6p) → **N4**; retrieval contracts homed (4q/6l), native ATM future → **N6** |
| 08 | Telemetry SDK split; honest config; structured logging | ◐ Partial | SDK/product split + OTel deps ✅ (3a/3b); structured logger ✗ (159 `console.*` calls today), typed env ✗ (252 `process.env` refs / 97 files), image-with-telemetry test ✗ → **N0/N3** |
| 09 | Persistence invariants fixed with the migration | ◐ Partial | `deliveryMode` durable + active-code index + CAS ✅ (WP2); seeds feature-owned ✅ (WP7); bounded queue acquisition ✗ → **N3** |
| 10 | Workers as thin composition roots + packaging | ✅ Complete* | WP5 5a; *production-image smoke not run (sandbox) → **N0** |
| 11 | Vertical slices behind forwarders, decreasing baseline | ✅ Complete | Executed as programme method (111 implementation commits) |
| 12 | Executable contracts + canonical documentation | ✅ Complete | `tests/` restored (227 tests); docs reconciled + completed by README/AGENTS/AI_CONTEXT package |

### 1.2 Priority findings ("must travel with the restructuring")

| Finding | Status | Pointer |
| --- | --- | --- |
| P1 staff/employee chat principal boundary | ✅ Closed | WP1 (404 on mismatch; cross-principal tests) |
| P1 CEO tools URL mismatch (`/api/tools/run` vs `/api/tools`) | ✅ Closed | WP1 (launcher aligned; route-contract test) |
| P1 foundation: missing canonical tests/docs | ✅ Closed | tests restored; README/AGENTS/AI_CONTEXT added pre-merge |
| P2 project persistence/uniqueness (`deliveryMode`, active-code index) | ✅ Closed | WP2 (migration + partial unique index + race tests) |
| P2 employee browser chat state account-scoping | ✅ Closed | WP1 |
| P1-conditional CLI/sandbox per-run OS isolation | ⏳ Open | **N2** — capabilities stay default-off until done |
| P1-conditional legacy remote-execution outcome semantics | ⏳ Open | **N2** |
| P2 sandbox route transport-vs-execution `ok` semantics | ⏳ Open | **N2** |
| P2 employee/session + HTTP hardening (revocation, JSON 401, body validation) | ⏳ Open | **N1** |
| P2 reliability (streamed limits ✅ 3n; OTel deps ✅ 3b; queue timeout, durable limits, logging, image verify ✗) | ◐ Partial | **N0/N3** |
| P2/P3 maintenance debt (GLBs, drizzle ranges, logs cleanup, probe visibility, Python locality, editor config) | ⏳ Open | **N5** |

## 2. Roadmap

```mermaid
flowchart LR
    subgraph NOW["Do first (host with Docker/browser)"]
        N0["N0 · Host verification<br/>image build+smoke · e2e run"]
    end
    subgraph SEC["Security correctness (separate CRs)"]
        N1["N1 · Session & HTTP hardening"]
        N2["N2 · Conditional-capability safety<br/>isolation + outcome semantics"]
    end
    subgraph REL["Reliability & completion"]
        N3["N3 · Bounded queue · durable limits<br/>structured logging · typed env"]
        N4["N4 · Tooling application layer<br/>port-type homes"]
    end
    subgraph DEBT["Independent cleanup"]
        N5["N5 · Maintenance debt"]
    end
    N0 --> N1
    N0 --> N2
    N1 --> N3
    N2 --> N3
    N3 --> N4
    N5 -. "any time, independent" .-> N4
    FUT["N6 · Future separate CRs<br/>native Agentic Test Mgmt · auth-leaf moves"]
    N4 --> FUT
```

Ordering logic: N0 needs only a host runtime and de-risks everything else (it verifies the packaging
the migration asserts). N1/N2 are correctness/security CRs — the review's P1/P2 conditionals — and
should land before any conditional capability is enabled. N3 removes the last autonomy gaps the review
flagged in runtime behaviour. N4 finishes decision 07's deferred application layer. N5 is schedulable
independently at any point. N6 is product work under new CRs, not migration debt.

## 3. Backlog items

Size: S ≤ 1 slice · M 2–4 slices · L programme. Every item: land via the AGENTS.md slice protocol
(gates green, ratchets stay zero, guard tests, ledger-style record in its own CR).

### N0 — Host verification (pre-release gate, not a code CR)

| ID | Item | Source | Acceptance gate | Size |
| --- | --- | --- | --- | --- |
| N0.1 | Production Docker image build + startup smoke (app, workers profile, telemetry enabled) | Review §10/§12; ledger R1 | Recorded build log + smoke outputs (meeting `--once` idle, delegation workers respond, telemetry spans exported) | S |
| N0.2 | Playwright e2e run incl. tools-console and staff/employee chat journeys; extend journeys for any failures exposed | Review §12; ledger R7 | `npm run test:e2e` green with recorded report | S–M |

### N1 — Session & HTTP hardening (P2 employee/session finding)

| ID | Item | Slice shape | Acceptance gate | Size |
| --- | --- | --- | --- | --- |
| N1.1 | Password rotation revokes other sessions deliberately (identity feature) | Identity application use case + infrastructure session store change; keep same-session semantics explicit | Tests: rotation kills other sessions, current flows unaffected | M |
| N1.2 | Protected APIs return JSON 401 (never HTML redirect): audit `src/proxy.ts` + `app/api/helpers/staff-access.ts` behaviour for API paths | Delivery-layer mapping only; policy stays in identity | Route-contract tests: API 401 JSON shape, page redirect unchanged | S |
| N1.3 | Complete JSON shape validation: presence bodies bounded via streamed reader (`platform/http/request-body`) not header+`req.json()`; tools route guards top-level `null`/non-object bodies | Owning-feature server adapters; bounded reader reuse | Malformed-body contract tests (null, array, oversized, split-chunk) | M |

### N2 — Conditional-capability safety (P1/P2 conditionals; keep default-off until merged)

| ID | Item | Slice shape | Acceptance gate | Size |
| --- | --- | --- | --- | --- |
| N2.1 | Sandbox/CLI per-run OS-level isolation (filesystem/UID/network), replacing lexical argv checks as the confinement mechanism | Tooling/platform transport slice behind existing default-off flags | Tests: intermediate-symlink escapes and sequential-tool abuse refused; isolation escape attempts fail closed | L |
| N2.2 | Execution-outcome semantics: distinguish acceptance vs success in legacy remote execution and sandbox routes (no `applied`/`ok:true` for failed/cancelled/timed-out work) | Transport/result mapping in owning adapters; outcome vocabulary in tooling domain | Route + orchestrator tests for failed/cancelled/timed-out/succeeded in both paths | M |
| N2.3 | Enablement gate review: only after N2.1+N2.2, separate approval record to flip any default-off capability | CR decision record (no code) | Recorded approval referencing test evidence | S |

### N3 — Reliability & observability completion (decision 08/09 residuals)

| ID | Item | Slice shape | Acceptance gate | Size |
| --- | --- | --- | --- | --- |
| N3.1 | Bounded queue acquisition in `src/platform/db/process-lock.ts` (acquisition timeout; today unbounded) | Platform-db primitive + caller adoption per feature | Deterministic contention/timeout tests; no caller change in outcome under no-contention | M |
| N3.2 | Durable employee mutation limits (replace process-local counters) | Employee application port + infrastructure store | Tests across process restart of limiter state | M |
| N3.3 | Structured redacted logging: `src/platform/logging/` logger (JSON, redaction, trace correlation), migrate 159 `console.*` calls subsystem-by-subsystem (never a god module) | One slice per subsystem; logger injected via platform port | No `console.*` in migrated subsystems (grep gate in slice); log-shape contract tests | L |
| N3.4 | Typed environment boundary: `platform/config/env.ts` definitions/validation; migrate 252 `process.env` refs (97 files) to owned reads — honestly, no ratchet-hiding exclusions | Per-area slices; preserve documented per-call flag semantics (e.g. trace-span/vfs flags) | `grep -rn "process.env" src` only inside owned config leaves; startup validation tests | L |

### N4 — Tooling/AI completion (decision 07 residual)

| ID | Item | Slice shape | Acceptance gate | Size |
| --- | --- | --- | --- | --- |
| N4.1 | Tooling application layer: extract submission/approval/execution/outcome use cases from `tooling/infrastructure` engines (orchestrator, direct-run) behind ports, per target §5.16 | Vertical slices per use case; infrastructure keeps adapters/store | Existing bound/unbound port tests stay green; unbound contexts still fail closed | L |
| N4.2 | Relocate `ToolExecutionServices` port type from `src/ai/tools/contracts` to its owning home (tooling domain or `platform/ai/contracts`) when next touched | Type-only move + facade re-export retirement | `lint:arch` green; no `src/ai` → feature-infrastructure imports introduced | S |
| N4.3 | Optional polish: narrow `src/platform/ai/index.ts` public API (review §06 sketch) | Barrel over existing leaves, consumers migrated gradually | No client-bundle poison (barrel stays server-only surface) | S |

### N5 — Maintenance debt (P2/P3, independent scheduling)

| Item | Note |
| --- | --- |
| Avatar GLB payloads | Compress/lazy-load; feature-UI asset budgets belong with workspace office slices |
| Drizzle caret RC ranges | Pin policy decision in CR (exact vs caret) + lockfile discipline |
| 404/crash-log cleanup, demo-mode probe visibility | Small owning-feature slices with tests |
| Python suite locality | Keep Python suites scoped to their tools; document invocation in README when touched |
| Editor/Node config | Add `.nvmrc` (Node 22) + `.editorconfig` to match `engines` |

### N6 — Future separate CRs (not migration debt)

| Item | Stance carried from the review |
| --- | --- |
| Native Agentic Test Management feature | Build on `features/retrieval` contracts; fail-closed evidence (incomplete/malformed evidence never yields a passing verdict); preserve provenance + unknown-status handling; **do not expand the external RASQ integration** |
| `platform/auth` pure-leaf relocation (`credential-rules`, `ceo`, `bootstrap-rules`, `operator-wording` → identity/workspace per target §9.5) | Recorded deviation retained at closeout; move only if a future change touches them anyway, via the seam rules — never as a standalone churn slice |

## 4. Definition of done for this backlog

Each N-item closes only with: gates green (`check` + build), ratchets still zero, guard/contract tests
for the behaviour claimed, and a CR/ledger-style record in its own change request. N0 closes with
recorded host-side outputs attached to the CR. N2.3 additionally requires the explicit enablement
approval. Nothing here reopens the completed migration's frozen invariants (AGENTS.md §1).
