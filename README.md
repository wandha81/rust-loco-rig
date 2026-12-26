# Loco × Rig AI chat

A database-free Rust web application using **Loco 1.4.0** for the web layer and **Rig** for AI agents and provider-neutral chat history.

## Run locally

1. Use Rust 1.97.1 or newer (Loco 1.4.0's toolchain requirement).
2. From this directory, copy the provider template:

   ```bash
   cp .env.example .env
   ```

3. Edit `.env` with either provider configuration:

   **OpenAI or an OpenAI-compatible gateway**

   ```bash
   AI_PROVIDER=openai
   OPENAI_API_KEY=your-api-key
   AI_MODEL=gpt-4o-mini
   # Optional: OPENAI_BASE_URL=https://your-gateway.example/v1
   ```

   **Local Ollama**
   ```bash
   AI_PROVIDER=ollama
   AI_MODEL=llama3.2
   OLLAMA_API_BASE_URL=http://localhost:11434
   ```

4. Load the environment and start the server:

   ```bash
   set -a
   . ./.env
   set +a
   cargo run --bin loco_rig_chat-cli
   ```

   The server listens on `0.0.0.0:5150`; open `http://localhost:5150`.
   Set `PORT`, `BINDING`, `LOCO_ENV`, or `LOG_LEVEL` to override the defaults.

The `.env` file is a template for your shell, not an automatic Loco configuration file. If your environment already provides the variables, you can skip that file and run `cargo run` directly.

## Monorepo layout: two layers

This repository is a two-layer system:

| Layer | Path | Stack | Port |
|---|---|---|---|
| **Frontend** — the RIMORA enterprise workspace UI | [`frontend/`](frontend/) (vendored from [syukri-radius/rimora](https://github.com/syukri-radius/rimora)) | Next.js + TypeScript, LangGraph, Drizzle/libSQL | 3000 |
| **Backend** — the governed workflow simulation kernel | this directory (`src/`) | Rust, Loco 1.4 + Rig 0.27 | 5150 |

**Boundary contract.** The backend owns governed workflow state as a REST resource:

```
POST   /api/runs                 create a run (delivery_intent: new|enhancement|bugfix)
GET    /api/runs                 list runs (tenant-scoped; X-Tenant header)
GET    /api/runs/{id}            run + approval records (404 across tenants)
POST   /api/runs/{id}/decisions  apply a gate decision {gate, decision, approver, role}
GET    /api/runs/{id}/ledger     hash-chained approval ledger + chain_valid
```

The frontend reaches these through a **relative prefix**: the Next.js server proxies
`/backend/api/*` → `LOCO_BACKEND_URL` (default `http://127.0.0.1:5150`) — see
`frontend/next.config.ts`. The browser never calls a backend host directly, so no CORS
or environment-specific URL is needed. Each layer also runs standalone: the frontend
keeps its own LangGraph/dbSqlite features, and the backend serves its API without the UI.

**Two backends, one frontend contract.** The frontend only depends on the relative
`/backend/api/*` prefix, so which backend serves it is a deployment decision:

| Mode | Backend | Choose when |
|---|---|---|
| **A — rimora full stack** (default) | rimora's own Next.js feature backend (LangGraph, Drizzle/libSQL) | you want the complete enterprise workspace with its own data plane |
| **B — lightweight Rust** | this Loco × Rig kernel (`src/`) via `LOCO_BACKEND_URL` | your customer wants a small-footprint, single-binary Rust API with governed workflow semantics — no ORM, no external database process; state is in-process today (durable SQLite lands with P0-5) |

The Rust backend is a **second backend API**, not a replacement: both modes serve the same
governed-run contract above, and each layer still runs standalone.

**Run both layers:**

```bash
# backend (this directory): see "Run locally" above; listens on 0.0.0.0:5150
cargo run --bin loco_rig_chat-cli

# frontend: Node >= 22
cd frontend
npm ci
npm run db:migrate
LOCO_BACKEND_URL=http://127.0.0.1:5150 npm run dev   # http://localhost:3000
```

See `RIMORA-SIMULATION-REVIEW.md` for the backend's design/roadmap and
`RIMORA-PEER-REVIEWS.md` for the review record.

## API

- `GET /` — embedded chat UI
- `GET /api/config` — provider and model status without credentials
- `POST /api/chat` — send `{ "message": "...", "conversation_id": null }`
- `GET|POST /api/conversations` — list or create conversations
- `GET|DELETE /api/conversations/{id}` — read or delete a conversation

Conversations are held in memory and reset when the server restarts. The UI renders model output as text, not HTML.

### Workflow runs API (governed — Rust backend)

Auth is simulated with transport headers: `X-Tenant` (data isolation, default `public`),
`X-Actor` (display identity), `X-Role` (typed RBAC claim — **required** on decisions; body
roles are never trusted).

- `POST /api/runs` — create a run: `{ "delivery_intent": "new|enhancement|bugfix" }`
- `GET /api/runs` — tenant-scoped list
- `GET /api/runs/{id}` — run + approval records (404 across tenants, so ids don't leak)
- `POST /api/runs/{id}/decisions` — body `{ "gate": "gate1|gate2|gate3", "decision": "approve|revise|hold|reject", "approver": "name" }`.
  Requires an `X-Role` authorized for `ApproveGate` (Sponsor, PMO, QA, Ops, Approver in the
  default policy) → `403` + stable reason code otherwise. Out-of-order decisions on terminal
  runs → `409` with `out_of_phase` / `run_closed`. An identical re-post is an **idempotent
  no-op** (no duplicate transition, no duplicate ledger record).
- `GET /api/runs/{id}/ledger` — hash-chained approval ledger + `chain_valid` tamper indicator

## Tests

```bash
cargo test
```

## Build note

The app uses a local `vendor/rig-core` copy of Rig 0.27.0. Only the OpenAI and Ollama provider modules are included; unrelated provider integrations and the deprecated all-provider dynamic client builder are omitted to keep compilation practical in memory-constrained environments. The application still uses Rig's `Agent`, `Chat`, and `Message` APIs directly.
