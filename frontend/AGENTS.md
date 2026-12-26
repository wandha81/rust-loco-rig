# AGENTS.md — RIMORA agent guardrails (read first, every session)

This file is the standing steer for any AI agent or engineer working in this repository.
It exists so the Clean Code Architecture completed in CR-20261224T000000Z (WP0–WP7)
**cannot silently regress**. Machine enforcement backs every rule below (`npm run lint:arch`
currently reports **0 warnings / 0 errors**); this file explains intent and procedure.

Deep context lives in [docs/AI_CONTEXT.md](./docs/AI_CONTEXT.md). The per-slice history is in
[docs/change-requests/20261224T000000Z-clean-code-architecture-migration-ledger.md](./docs/change-requests/20261224T000000Z-clean-code-architecture-migration-ledger.md).
**Do not read the CR §4.1 mega-paragraphs for orientation** — read the ledger rows instead.

## 1. Frozen invariants (never break)

```mermaid
flowchart TD
    A[Proposed change] --> B{Does it need a new import across a layer boundary?}
    B -- No --> C[Proceed: gates must stay green]
    B -- Yes --> D{Is it via barrel, ui/, or server/*actions seam?}
    D -- Yes --> E{Is the seam narrow, one engine family?}
    D -- No --> F[STOP: redesign behind own feature barrel/seam or inject a port]
    E -- Yes --> C
    E -- No --> F
```

1. **Both ratchets stay at zero.** `scripts/architecture/legacy-edges.json` (all rules `{}`)
   and `scripts/architecture/legacy-sizes.mjs` (both maps empty) must stay empty.
   **Never add a baseline entry or a size ceiling to make a change pass.** If a change seems
   to need one, the design is wrong: extract, inject a port, or narrow the seam instead.
   `scripts/architecture/check.mjs` fails on unbaselined *and* stale entries by design.
2. **Cruiser rules in `.dependency-cruiser.cjs` are not to be weakened.** Error-severity
   rules (`shared-pure`, `domain-pure`, `application-ports-only`, `ui-no-infrastructure`,
   `feature-isolation`, `features-not-up`, `business-no-*`, `ai-public-use-cases`, `unresolved`)
   stay errors. Warn rules (`platform-not-up`, `db-boundary`, `no-circular`) stay warn-with-
   empty-baseline, which makes any new violation a gate error. Raising an ESLint line budget
   (400 src / 300 ui+components / 250 schema / 80 route+server-action functions) requires a
   committed extraction plan in the CR — budget increases to fit new code are forbidden.
3. **Route surface is frozen.** No route URL, dynamic parameter, route group, page, or public
   JSON contract changes without a separate, explicit contract review. Handlers stay thin
   adapters (parse → use case via seam → map response); business rules never enter `src/app`.
4. **`src/lib` and `src/db` stay deleted.** No catch-all library folder, no compatibility
   forwarders without a removal condition and zero-caller retirement test.

## 2. Layer rules (who may import whom)

| From | May import | Never import |
| --- | --- | --- |
| `src/shared/**` | nothing outside `src/shared` | features, platform, `src/ai`, frameworks, Node built-ins, Drizzle |
| `features/*/domain/**` | `src/shared`, own domain | everything else (incl. other features' domain) |
| `features/*/application/**` | `src/shared`, own domain/application, feature barrels (type + port surface) | infrastructure, platform internals, frameworks |
| `features/*/infrastructure/**` | platform, schema, db client, own feature, sanctioned seams | — (server-only; implements ports) |
| `features/*/ui/**`, `src/components/**` | generic `components/ui`, public barrel types, other features' `ui/` leaves, `server/*actions.ts` | infrastructure, platform, persistence, `server-only` |
| `src/platform/**` | `src/shared`, other platform, ports in `platform/ai/contracts` | features, `src/app`, `src/components`, `src/ai` |
| `src/ai/**` | platform, shared, feature barrels + `server/*actions.ts` seams | feature infrastructure internals |
| `src/app/**` | feature server modules/loaders, components | persistence directly (`db-boundary`) |

Cross-feature code access has exactly three sanctioned paths: the owning feature's
**barrel** (`index.ts` — application/domain surface only, never server-only infrastructure),
its **`ui/` leaves**, or its **narrow `server/*actions*.ts` seams**. Wide seams and barrel
re-exports of infrastructure become cycle hubs (511-error incident, slice 4c; recurrence 6g/6j):
one seam per engine family, always.

## 3. Slice protocol for the next change request

1. **Orient cheaply**: this file → the relevant section of `docs/AI_CONTEXT.md` → ledger rows
   for the touched area → git log subjects. Never bulk-read the CR/target/review epics.
2. **Write the CR first**: scope, owner per module, exit evidence, and which frozen invariants
   the change touches (must be "none" unless explicitly renegotiated). Approval before code.
3. **Smallest reversible slice**: one bounded context; behaviour-preserving moves via `git mv`
   + focused codemods; record intent in the commit subject (`slice N — …`).
4. **Gates, every slice, recorded**: `npm run typecheck && npm run lint && npm run lint:arch && npm test && npm run build`.
   Record exact results; never infer a pass from inspection. No slice lands with new warnings.
5. **Guard what you retire**: deletions/retirements get a contract test asserting the old path
   stays deleted (pattern: `tests/contract/lib-retirements.test.mjs`).
6. **Record**: CR living entry + ledger row per slice (hash, scope, tests, ratchet effect);
   update PR body. Ratchets may only shrink — a slice that grows either is rejected.

## 4. Token economy (how to explore this repo)

- Prefer `grep -rn`/`git log --follow`/`rg --files` over reading whole mega-files; read headers + targeted ranges.
- The ledger (§2 rows, §3 homes) replaces ~130k tokens of CR narrative. `docs/AI_CONTEXT.md` §6 has copy-paste search recipes.
- `docs/reviews/*` and the CR §4.1 are historical evidence: consult by heading/grep, never end-to-end.

## 5. If a gate fails

Fix the design, not the ratchet. Common traps and their exits: cross-feature need → narrow
`server/*actions.ts` seam or injected port; platform needs product data → port in
`platform/ai/contracts` or move the policy to the owning feature; oversized file → extract
verbatim behind a factory/hook/section seam and lower nothing (budgets are already final);
cycle → break it with a leaf module (precedents: `shared/redaction.ts` 7a, `mcp-agent-identity.ts` 7b,
`seed-memo.ts` aggregation 7e).
