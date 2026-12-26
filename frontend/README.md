# RIMORA

RIMORA is a simulated enterprise workspace (Next.js + TypeScript, Node ≥ 22) in which AI agents —
the CEO, C-suite, managers and staff bots — run projects end to end: chat, meetings, SDLC delivery
with phase gates and evidence, delegation/deep-agent reports, finance, knowledge/context, approvals,
audit and telemetry. Staff and employee surfaces share one codebase over a libSQL/SQLite database.

The codebase follows a strict Clean Code Architecture: pure feature domains, application use cases
behind injected ports, server-only infrastructure adapters, generic platform services, and thin
Next.js delivery handlers. The architecture is **executable, not aspirational** — dependency rules
run in CI-equivalent local gates (`npm run lint:arch` currently reports **0 warnings / 0 errors**)
and both legacy ratchets (dependency baseline, size ceilings) sit at zero.

```mermaid
flowchart LR
    Browser["Browser<br/>(staff / employee / login)"] --> App["src/app<br/>thin pages + route handlers"]
    App --> Server["features/*/server<br/>seams + composition"]
    Server --> AppUC["features/*/application<br/>use cases + ports"]
    Server --> Infra["features/*/infrastructure<br/>Drizzle / provider adapters"]
    AppUC --> Domain["features/*/domain<br/>pure rules"]
    AppUC -. ports .-> Infra
    Infra --> Platform["src/platform<br/>db · ai · auth · http · telemetry"]
    Platform --> DB[("libSQL / SQLite")]
    Platform --> Providers["LLM providers"]
    Workers["src/workers<br/>meetings · delegation · supervisor"] --> Server
    Workers --> Infra
    UI["features/*/ui + components/ui"] --> App
```

## Quickstart

```bash
npm ci                  # install (Node >= 22, see package.json engines)
npm run db:migrate      # apply Drizzle migrations to DATABASE_URL (libSQL/SQLite)
npm run dev             # http://localhost:3000
```

On first run the demo workspace seeds itself (agents, models, projects, skills, visitors) unless
the enterprise is in clean mode. Set `DATABASE_URL` for your libSQL/SQLite target before migrating.

## Everyday commands

| Command | What it does |
| --- | --- |
| `npm run dev` / `npm run build` / `npm start` | Next.js dev server (port 3000) / production build / start |
| `npm run check` | typecheck + lint + architecture + tests (the full local gate) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint incl. file/function size budgets (400 src / 300 ui / 250 schema / 80 handler fn) |
| `npm run lint:arch` | dependency-cruiser architecture rules against the (empty) legacy baseline |
| `npm test` | Node test suite (unit, contract, integration) |
| `cd sidecar && PYTHONPATH=. python -m pytest tests` | DeepAgent sidecar suite (CPython 3.11, hash-locked deps from `requirements-dev.lock`; 25 tests) |
| `cd sandbox-worker && python -m pytest tests` | Sandbox worker suite (CPython 3.11, `pytest` only; 52 tests) |
| `npm run test:e2e` | Playwright browser journeys (needs browser runtime) |
| `npm run db:generate` / `db:migrate` | Drizzle migration authoring / applying |
| `npm run workers` | combined worker composition (meetings + delegation + supervisor) |
| `npm run meeting:worker[:once\|:expire\|:prune]` | meeting worker entrypoints |
| `npm run project:delegation-worker` · `sdlc:deepagent-worker` | delegation / SDLC deep-agent workers |
| `npm run mcp:stdio` (+ `:rimora` / `:github` / `:jira` / `:google-drive`) | MCP server over stdio, per scope |

## Repository map

```text
src/
├── app/            Next.js delivery only: pages, thin route handlers, staff-access adapter
├── components/     ui/ (generic primitives) · layout/ (AppShell, ThemeSwitcher)
├── features/       bounded contexts, each: domain/ application/ infrastructure/ server/ ui/ index.ts
│                   agents approvals audit chat delegation delivery employee finance identity
│                   knowledge meetings notifications projects retrieval telemetry tooling tour
│                   visual-guide workflows workspace
├── platform/       ai/ (provider transport behind ports) · db/ (client, schema, seed/core primitives)
│                   auth/ http/ config/ telemetry/ (generic infrastructure only)
├── shared/         16 dependency-free cross-feature contracts (sdlc, rank, model, tooling, redaction, …)
├── workers/        Node composition roots (supervisor, meetings, delegation) — same use cases as web
├── instrumentation.ts · proxy.ts
scripts/            architecture ratchets (check.mjs, legacy-*.json/mjs — both empty), operator CLIs, loaders
tests/              unit / contract / integration suites (contract tests pin every architecture retirement)
docs/               adr/ · architecture/ (target, AI context) · change-requests/ (CR + slice ledger) · reviews/
```

Layer law, enforced by `.dependency-cruiser.cjs`: `shared` and feature `domain` import nothing
framework-bound; `application` depends on ports, not infrastructure; `platform` never imports
features/app/ai; UI never imports infrastructure or platform; cross-feature access goes through the
owning feature's barrel, its `ui/` leaves, or a narrow `server/*actions.ts` seam.

## Documentation

| Document | Read it when… |
| --- | --- |
| [AGENTS.md](./AGENTS.md) | You are an AI agent (or engineer) about to change code — frozen invariants + slice protocol |
| [docs/AI_CONTEXT.md](./docs/AI_CONTEXT.md) | You need fast, token-efficient orientation: layer map, hot homes, search recipes |
| [Slice ledger](./docs/change-requests/20261224T000000Z-clean-code-architecture-migration-ledger.md) | You need the structured history (111 slices: hash, scope, tests, ratchet) or current canonical homes |
| [CR-20261224T000000Z](./docs/change-requests/20261224T000000Z-clean-code-architecture-migration.md) | You need the original narrative evidence per work package (search by heading — it is long) |
| [ADR-2026-12-24-01](./docs/adr/2026-12-24-clean-code-architecture-target.md) · [Target structure](./docs/architecture/target-file-structure.md) | You need the approved destination architecture and per-area ownership mapping |
| [Next-implementation backlog](./docs/reviews/2026-12-25-next-implementation-backlog.md) | You are planning follow-up work after the migration (derived from the final review) |
| [ADR-2026-12-25-01](./docs/adr/2026-12-25-next-implementation-architecture.md) · [CR-20261225T000000Z](./docs/change-requests/20261225T000000Z-next-implementation-hardening.md) | The follow-up hardening programme (N0–N5): decisions, gates, acceptance criteria |
| [docs/reviews/](./docs/reviews/2026-12-24-final-review.md) | You want the original architecture reviews and their dispositions |

## Working on this codebase

1. Read `AGENTS.md` first. The ratchets (`legacy-edges.json`, `legacy-sizes.mjs`) stay at zero —
   never add a baseline entry or raise a size budget to make a change pass.
2. Work in small vertical slices: extract → repoint → gates → guard test → record in CR/ledger.
3. Run the full gate before every commit: `npm run check && npm run build`.

Production packaging: the `Dockerfile` copies `src/` wholesale (workers ship in the image);
`compose.yaml` defines a profile-gated `workers` service. GitHub Actions is intentionally disabled
for this repository — local gates above are the verification contract.
