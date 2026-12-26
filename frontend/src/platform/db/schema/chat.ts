import {
  index,
  integer,
  sqliteTable,
  primaryKey,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { autoIncrementId, currentTimestampMs } from "./common";
import { agents } from "./agents";
import { employeeAccounts } from "./employee";

export const chatMessages = sqliteTable(
  "chat_messages",
  {
    id: autoIncrementId(),
    sessionId: text("session_id").notNull(),
    agentId: integer("agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    role: text("role").notNull(), // user | assistant
    content: text("content").notNull(),
    source: text("source").notNull().default("user"), // user | model | local
    sourceLabel: text("source_label").notNull().default(""),
    continuationId: text("continuation_id"),
    createdAt: currentTimestampMs("created_at"),
  },
  (t) => [
    index("chat_session_idx").on(t.sessionId, t.agentId),
    uniqueIndex("chat_messages_continuation_id_idx").on(t.continuationId),
  ],
);

/**
 * A durable conversation: one bot, one owner, one opaque session key that `chat_messages` already
 * uses. Archiving hides a conversation from the active list and freezes the composer; nothing here
 * deletes message history.
 */
export const chatSessions = sqliteTable(
  "chat_sessions",
  {
    id: autoIncrementId(),
    /** The opaque key the browser sends; also the `chat_messages.session_id` this row describes. */
    sessionId: text("session_id").notNull(),
    agentId: integer("agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    /** The owner who started the conversation. Null stays readable but is not listed. */
    ownerId: integer("owner_id").references(() => agents.id, { onDelete: "set null" }),
    /**
     * The human employee whose own workstation chat this conversation is. Null for staff
     * conversations. Employee rows always have `owner_id` NULL, which the staff /chats
     * listings already exclude, so the two principals never read each other's threads.
     */
    employeeAccountId: integer("employee_account_id").references(() => employeeAccounts.id, { onDelete: "set null" }),
    title: text("title").notNull().default(""),
    /** "How this conversation should go", validated server-side before it is stored. */
    steer: text("steer").notNull().default(""),
    archivedAt: integer("archived_at", { mode: "timestamp_ms" }),
    createdAt: currentTimestampMs("created_at"),
    updatedAt: currentTimestampMs("updated_at"),
  },
  (t) => [
    uniqueIndex("chat_session_key").on(t.sessionId),
    index("chat_session_owner_idx").on(t.ownerId, t.agentId),
    index("chat_session_employee_idx").on(t.employeeAccountId, t.agentId),
    index("chat_session_archived_idx").on(t.archivedAt),
  ],
);

export const chatMemories = sqliteTable(
  "chat_memories",
  {
    sessionId: text("session_id").notNull(),
    agentId: integer("agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    content: text("content").notNull().default(""),
    updatedAt: currentTimestampMs("updated_at"),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.agentId] })],
);

/**
 * Append-only validation events for chat replies: helpful/not-helpful votes and chip/link clicks.
 * This is a measurement trail, not an audit or AI-call trail. Rows are never edited or deleted;
 * the retention rule marks them `archivedAt` so they leave the summary without vanishing.
 */
export const chatFeedback = sqliteTable(
  "chat_feedback",
  {
    id: autoIncrementId(),
    sessionId: text("session_id").notNull(),
    agentId: integer("agent_id").references(() => agents.id, { onDelete: "set null" }),
    messageId: integer("message_id").references(() => chatMessages.id, { onDelete: "set null" }),
    ownerId: integer("owner_id").references(() => agents.id, { onDelete: "set null" }),
    kind: text("kind").notNull(), // helpful | not_helpful | clear_vote | click
    targetKind: text("target_kind").notNull().default(""), // page | link | ""
    targetRef: text("target_ref").notNull().default(""), // pathname or hostname only
    createdAt: currentTimestampMs("created_at"),
    archivedAt: integer("archived_at", { mode: "timestamp_ms" }),
  },
  (t) => [
    index("chat_feedback_owner_created_idx").on(t.ownerId, t.createdAt),
    index("chat_feedback_message_idx").on(t.sessionId, t.messageId),
    index("chat_feedback_kind_created_idx").on(t.kind, t.createdAt),
  ],
);
