import type { GuideDiagram } from "./guide-diagram-types";

/** Visual-guide diagram entries (set 2 of 3), composed by diagrams.ts. Extracted verbatim (slice 4ap). */
export const GUIDE_DIAGRAMS_2: GuideDiagram[] = [
  {
    key: "notifications",
    title: "How an event becomes a notification",
    caption:
      "Only real events write notifications. Recipients come from the hierarchy and audience rules the rest of the app already uses, and each bot gets at most one row per event.",
    chart: `flowchart TD
  E["Event happens<br/>status request, blocker, sprint close, gate, summons, context publish"] --> S["Server action or route handler"]
  S --> R["Recipient rule<br/>hierarchy.ts + project-policy.ts + contexts.ts"]
  R --> D{"dedupe key<br/>(bot, category:source)"}
  D -->|new| I["notifications row<br/>readAt, dismissedAt"]
  D -->|seen| X["Nothing written"]
  I --> P["/notifications<br/>filter by state"]
  P --> N["Navigation badge<br/>unread count"]
  P --> M["Mark read · mark all (bounded) · dismiss"]`,
  },
  {
    key: "audit",
    title: "Seven trails, one read-only list",
    caption:
      "The audit log reads append-only records, normalises them and filters in memory. Actors are keyed by id where the trail stores one, so names never merge two bots. The only write is an archive run, which marks rows and never deletes one; the CSV is generated server-side from the same query.",
    chart: `flowchart LR
  A["project_activity"] --> N["normaliser<br/>src/features/audit/infrastructure/audit.ts"]
  B["project_status_requests"] --> N
  C["scrum_notes"] --> N
  D["meetings"] --> N
  E["context_documents"] --> N
  F["finance_entries"] --> N
  F2["revenue_entries"] --> N
  N --> G["getAuditEntries<br/>cap 1,000 per trail"]
  G --> H["filter: project, actor, trail, state, dates"]
  H --> I["/audit<br/>25 rows per page"]
  H --> J["/api/audit/export<br/>CSV of the same filter"]
  I --> A2["/audit/actor/id-7<br/>or name-Juno"]
  A2 -->|"same normaliser<br/>same cap"| H
  K["retention window<br/>assistant_settings"] --> L["archive run"]
  O["authenticated shared account<br/>linked owner-CEO"] -->|"actor attribution"| L
  L --> M[("audit_runs<br/>+ audit_archive_marks")]
  M -->|"marks hide rows"| H
  M --> N
  L -.->|"never deletes"| A`,
  },
  {
    key: "ai-call-instrumentation",
    title: "How one AI call becomes a recorded row",
    caption:
      "Every attempt passes through one boundary: callProvider() records it with recordAiCall, which redacts headers, reads the provider's own usage and applies the CEO's opt-in body cap before a single row lands in ai_calls. The audit trail and /ai-calls both read that table — neither ever re-runs the call.",
    chart: `flowchart TD
  A["Call site<br/>chat · stand-up · meeting · SDLC report"] -->|"workflow, actorId, actorName<br/>prompt component sizes"| B["ai.ts · callProvider()<br/>the one shared boundary"]
  B --> C{"Provider attempt"}
  C -->|"success · http error · timeout<br/>malformed · empty"| D["recordAiCall()<br/>src/features/telemetry/infrastructure/ai-calls.ts"]
  C -.->|"no key for this model"| N["recordNoKeyAiCall()<br/>nothing sent, latency 0"]
  D --> R["redactHeaders()<br/>only allowlisted values survive"]
  D --> U["extractUsage()<br/>provider-reported, else missing"]
  D --> T{"captureBodies?"} 
  T -->|"off (default)"| H["hash + byte size only"]
  T -->|"on · CEO confirmed"| W["write .dat under AI_CALL_BLOB_ROOT + store relative path<br/>capped by maxBodyChars; marked truncated when cut"]
  R --> DB[("ai_calls<br/>one append-only row per attempt")]
  U --> DB
  H --> DB
  W --> DB
  N --> DB
  DB --> P["/ai-calls<br/>filters · aggregate GROUP BY · one-call detail"]
  DB --> AU["/audit<br/>ai_call trail, capped"]
  P -->|"archiveAiCalls()"| M["archived_at stamp<br/>hidden, never deleted"]
  M --> DB
  G["resolveCeo()<br/>active owner + rank = ceo"] -->|"AI-call settings + telemetry archive"| P`,
  },
  {
    key: "finance",
    title: "Where every finance figure comes from",
    caption:
      "Budgets, the cost ledger and revenue actuals are recorded; labour is derived from recorded sprints. The forecast is computed by src/features/finance/domain/forecast.ts from the recorded ledgers — always a range with confidence, never a single figure, never a recorded fact.",
    chart: `flowchart TD
  B["project_budgets<br/>approved amount + rate"] --> L["financeLine()"]
  S["project_sprints<br/>recorded delivered points"] --> L
  E["finance_entries<br/>append-only cost ledger"] --> L
  L --> C["Actual spend<br/>labour + ledger"]
  L --> K["Committed spend<br/>open points × rate"]
  L --> V["Variance<br/>budget − actual"]
  L --> P["Cost per delivered point"]
  R["revenue_entries<br/>append-only revenue ledger"] --> FC
  E --> FC["forecast-series.ts<br/>least-squares ± 1σ"]
  FC --> G["Forecast: 6 months<br/>range + confidence"]
  FC --> Y["YoY vs prior calendar year<br/>actual or projected"]
  C --> T["Portfolio totals<br/>CEO / CFO / CTO only"]
  K --> T
  V --> T
  G --> F
  Y --> F["/finance"]
  M["Manager view<br/>own projects, read-only"] --> L`,
  },
  {
    key: "sdlc-vfs",
    title: "Internal SDLC virtual filesystem",
    caption: "The server-side mounts are default-off and are not model tools. Artifact publication is a separate staff action. Sandbox execution is not available: only request validation and authentication primitives exist.",
    chart: `flowchart TD
  P["Server-resolved acting identity"] --> G["Master and mount gates"]
  G --> S["Scratch: principal and thread"]
  G --> M["Memories: scope and audience"]
  G --> C["Contexts and skills: rank-filtered reads"]
  G --> A["Artifacts: project membership and audience"]
  G --> T["Toolspace: confined reads only"]
  H["Authenticated staff"] --> R["Publish reviewed artifact version"]
  A --> R`,
  },
  {
    key: "sdlc-cr-dogfood",
    title: "CR-workflow dogfooding graph (default off)",
    caption:
      "When SDLC_CR_DOGFOOD_ENABLED=true, triage, plan drafting, and spawn-free verification evidence run under subordinate 3A child identities with an append-only status ledger. Implementation remains human/branch-based (P-2 boundary), and every governance decision (scope, Plan Approval, PR merge, release, risk acceptance) stays strictly human.",
    chart: `flowchart TD
  F{"SDLC_CR_DOGFOOD_ENABLED<br/>exactly true?"}
  F -->|no| Z["Fail closed: disabled<br/>zero DB reads"]
  F -->|yes| T["Stage 1: Read-only triage<br/>3A child + risk==='read'<br/>advisory draft only"]
  T --> HG1["Human Gate: review & post triage"]
  HG1 --> P["Stage 2: Plan draft<br/>UTC naming + Status: Draft<br/>queued files.create v1"]
  P --> HG2["Human Gate: Plan Approval<br/>pinned to exact plan SHA-256"]
  HG2 --> I["Stage 3: Human branch implementation<br/>(no autonomous code execution — P-2)"]
  I --> V["Stage 4: Spawn-free verify.ts<br/>frozen 9-check §8 manifest<br/><=3 repairs -> escalated_human"]
  V -->|fail <=3| I
  V -->|fail >3| ESC["escalated_human"]
  V -->|pass| HG3["Human Gate: Security review,<br/>PR merge, release & close"]
  T -.-> L[("cr_workflow_events<br/>append-only ledger")]
  P -.-> L
  V -.-> L
  HG1 -.-> L
  HG2 -.-> L
  HG3 -.-> L`,
  },
];
