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
 * A bot's inbox. Rows are written when a real workspace event happens, fanned out to the
 * recipients the hierarchy defines, and deduplicated by `dedupe_key` so re-running the
 * same event never double-notifies. Read and dismissed state is per bot.
 */
export const notifications = sqliteTable(
  "notifications",
  {
    id: autoIncrementId(),
    agentId: integer("agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    /** status_request | blocked_task | sprint_closed | sprint_overrun | gate_closed | meeting_summon | context_published */
    category: text("category").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    /** Where the inbox links to, e.g. /dashboard?project=4. */
    href: text("href").notNull().default("/"),
    projectId: integer("project_id").references(() => projects.id, { onDelete: "cascade" }),
    /** The record that caused it, so the inbox can point back without a join table. */
    sourceTable: text("source_table").notNull().default(""),
    sourceId: integer("source_id"),
    /** Stable per event and recipient: one row per bot per event. */
    dedupeKey: text("dedupe_key").notNull(),
    createdAt: currentTimestampMs("created_at"),
    readAt: integer("read_at", { mode: "timestamp_ms" }),
    dismissedAt: integer("dismissed_at", { mode: "timestamp_ms" }),
  },
  (t) => [
    uniqueIndex("notifications_agent_dedupe_idx").on(t.agentId, t.dedupeKey),
    index("notifications_agent_state_idx").on(t.agentId, t.dismissedAt, t.createdAt),
  ],
);

/** Atomic delivery reservation per (channel, hashed recipient, event); failure remains retryable. */
export const notificationDeliveries = sqliteTable("notification_deliveries", {
  id: autoIncrementId(),
  channel: text("channel").notNull(),
  recipientHash: text("recipient_hash").notNull(),
  eventHash: text("event_hash").notNull(),
  status: text("status").notNull().default("pending"), // pending | sent | failed
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: currentTimestampMs("next_attempt_at"),
  lastError: text("last_error"),
  createdAt: currentTimestampMs("created_at"),
  updatedAt: currentTimestampMs("updated_at"),
}, (t) => [uniqueIndex("notification_deliveries_unique_idx").on(t.channel, t.recipientHash, t.eventHash)]);

/**
 * Notification log: every outbound attempt to an external channel, so a failed
 * delivery is visible and can be retried or investigated. Append-only.
 */
export const notificationLog = sqliteTable("notification_log", {
  id: autoIncrementId(),
  channel: text("channel").notNull(), // telegram | discord | whatsapp | email
  recipient: text("recipient").notNull(), // chat id / email / phone
  category: text("category").notNull(), // status_request | gate_closed | verification_result | ...
  title: text("title").notNull(),
  body: text("body").notNull(),
  href: text("href"),
  projectId: integer("project_id").references(() => projects.id, { onDelete: "set null" }),
  sourceTable: text("source_table"), // what record this notification describes
  sourceId: integer("source_id"),
  dedupeKey: text("dedupe_key").notNull(), // channel:dedupe_key
  status: text("status").notNull().default("sent"), // sent | failed | rate_limited
  error: text("error"), // provider error message, if any
  createdAt: currentTimestampMs("created_at"),
}, (t) => [
  index("notification_log_channel_idx").on(t.channel),
  index("notification_log_dedupe_idx").on(t.dedupeKey),
  index("notification_log_created_idx").on(t.createdAt),
]);
