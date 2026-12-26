import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { autoIncrementId, currentTimestampMs } from "./common";
import { agents } from "./agents";
import { projects } from "./projects";

/**
 * One budget per project, owned by the C-suite. Money is stored in integer minor units:
 * IDR is stored as whole rupiah (its minor unit is not in circulation), so every amount in
 * this table and in `finance_entries` is a `bigint`-safe integer of rupiah.
 */
export const projectBudgets = sqliteTable(
  "project_budgets",
  {
    id: autoIncrementId(),
    projectId: integer("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    /** Approved budget for the project, in minor units (whole rupiah for IDR). */
    budgetMinor: integer("budget_minor").notNull().default(0),
    /** Labour cost of one delivered story point, in the same minor units. 0 disables labour cost. */
    ratePerPointMinor: integer("rate_per_point_minor").notNull().default(0),
    /** ISO 4217 code; IDR only in practice, kept so the formatter is explicit. */
    currency: text("currency").notNull().default("IDR"),
    note: text("note").notNull().default(""),
    updatedById: integer("updated_by_id").references(() => agents.id, { onDelete: "set null" }),
    createdAt: currentTimestampMs("created_at"),
    updatedAt: currentTimestampMs("updated_at"),
  },
  (t) => [uniqueIndex("project_budgets_project_idx").on(t.projectId)],
);

/**
 * Append-only ledger of actual, non-labour cost against a project. Corrections are new
 * rows with category `adjustment`; nothing is edited or deleted, so every figure on the
 * finance page can be traced back to the row that produced it.
 */
export const financeEntries = sqliteTable(
  "finance_entries",
  {
    id: autoIncrementId(),
    projectId: integer("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    /** licences | infrastructure | vendor | travel | other | adjustment */
    category: text("category").notNull().default("other"),
    description: text("description").notNull().default(""),
    /** Signed minor units: positive is a cost, negative is a credit (adjustments only). */
    amountMinor: integer("amount_minor").notNull().default(0),
    /** The day the cost was incurred, stored as YYYY-MM-DD. */
    incurredOn: text("incurred_on").notNull(),
    createdById: integer("created_by_id").references(() => agents.id, { onDelete: "set null" }),
    createdByName: text("created_by_name").notNull().default(""),
    createdAt: currentTimestampMs("created_at"),
  },
  (t) => [index("finance_entries_project_idx").on(t.projectId, t.incurredOn)],
);

/**
 * Append-only ledger of actual revenue recognised against a project, one row per
 * recognition event. Corrections are new rows with stream `adjustment`; nothing is edited
 * or deleted. The finance forecast reads this table (and only this table) for its revenue
 * history — a figure that cannot be traced to a row here does not exist.
 */
export const revenueEntries = sqliteTable(
  "revenue_entries",
  {
    id: autoIncrementId(),
    projectId: integer("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    /** licences | subscriptions | services | support | other | adjustment */
    stream: text("stream").notNull().default("other"),
    description: text("description").notNull().default(""),
    /** Signed minor units: positive is recognised revenue, negative is a reversal (adjustments only). */
    amountMinor: integer("amount_minor").notNull().default(0),
    /** The day the revenue was recognised, stored as YYYY-MM-DD. */
    recognisedOn: text("recognised_on").notNull(),
    createdById: integer("created_by_id").references(() => agents.id, { onDelete: "set null" }),
    createdByName: text("created_by_name").notNull().default(""),
    createdAt: currentTimestampMs("created_at"),
  },
  (t) => [index("revenue_entries_project_idx").on(t.projectId, t.recognisedOn)],
);

/**
 * Phase 3E: append-only cost posting ledger (plan §3.4 D4, issue #23). One `cost` row per
 * provider call when — and only when — provider usage and an unexpired `model_pricing` row
 * both exist; `unknown` cost produces no row (gap is derivable from `ai_calls`). A
 * `promotion` row is the idempotency marker for staff promotion into `finance_entries`
 * (D-E8): revocation-style append, never an UPDATE. Totals must always filter
 * `entry_kind = 'cost'` — promotion markers carry a NULL amount on purpose.
 */
export const agentCostPostings = sqliteTable(
  "agent_cost_postings",
  {
    id: autoIncrementId(),
    /** Deterministic unique key: `<call_id>:<method>:p<pricing_id>` (cost), `promote:<key>` (marker). */
    postingKey: text("posting_key").notNull(),
    /** cost | promotion */
    entryKind: text("entry_kind").notNull().default("cost"),
    /** Promotion markers only: the source cost posting key being marked. NULL on cost rows. */
    promotesPostingKey: text("promotes_posting_key"),
    /** `ai_calls.call_id` of the provider attempt (observational reference, no FK). */
    callId: text("call_id").notNull(),
    /** Server-resolved via the task correlation when available; NULL means unbudgeted (D-E3). */
    projectId: integer("project_id"),
    /** Copied correlation for reconciliation. */
    agentTaskId: text("agent_task_id"),
    runId: text("run_id"),
    delegationRunId: text("delegation_run_id"),
    provider: text("provider").notNull(),
    modelId: text("model_id").notNull(),
    /** `model_pricing.id` the estimate used; NULL on promotion markers. */
    pricingId: integer("pricing_id"),
    /** Integer minor units; NULL on promotion markers — totals filter `entry_kind`. */
    amountMinor: integer("amount_minor"),
    currency: text("currency").notNull().default("IDR"),
    /** Estimation method label (cost rows) or `rimora-promotion.v1` (markers). */
    method: text("method").notNull(),
    /** Confidence label, e.g. `provider-usage-staff-pricing`; never a bare number. */
    confidence: text("confidence").notNull(),
    createdAt: currentTimestampMs("created_at"),
  },
  (t) => [
    uniqueIndex("agent_cost_postings_key_idx").on(t.postingKey),
    // SQLite unique indexes permit many NULLs, so cost rows are unaffected;
    // exactly one promotion marker may exist per source posting.
    uniqueIndex("agent_cost_postings_promotes_idx").on(t.promotesPostingKey),
    index("agent_cost_postings_call_idx").on(t.callId),
    index("agent_cost_postings_project_idx").on(t.projectId, t.entryKind),
  ],
);
