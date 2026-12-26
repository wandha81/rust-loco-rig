import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { MeetingLine } from "@/shared/db-schema-types";
import { autoIncrementId, currentTimestampMs } from "./common";
import { agents } from "./agents";

/** A simulated internal meeting: a bot convenes one or more colleagues, or higher management summons a team. */
export const meetings = sqliteTable(
  "meetings",
  {
    id: autoIncrementId(),
    kind: text("kind").notNull().default("discussion"), // discussion | summon | smallTalk
    /** Where the meeting is held: a room key from the office plan. */
    place: text("place").notNull().default("scrum"),
    topic: text("topic").notNull().default(""),
    callerId: integer("caller_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    /** The caller's name at the time the meeting was held; see `project_activity.actor_name`. */
    callerName: text("caller_name").notNull().default(""),
    // JSON array of agent IDs. Kept as JSON so the row does not depend on a second join table.
    participantIds: text("participant_ids", { mode: "json" }).$type<number[]>().notNull().default([]),
    agenda: text("agenda").notNull(),
    transcript: text("transcript", { mode: "json" }).$type<MeetingLine[]>().notNull().default([]),
    source: text("source").notNull().default("local"), // model | local
    sourceLabel: text("source_label").notNull().default(""),
    createdAt: currentTimestampMs("created_at"),
  },
  (t) => [index("meetings_caller_idx").on(t.callerId), index("meetings_created_idx").on(t.createdAt)],
);

/**
 * One supervisor-driven meeting run. Separated from `meetings` so a draft can never appear as a
 * held meeting: the `meetings` row is written only after the HITL decision. The LangGraph
 * checkpoint thread (`thread_id = threadId`) holds the resumable graph state; this row is the
 * durable queue/lease/pending-draft record the worker and the UI read.
 */
export const meetingRuns = sqliteTable("meeting_runs", {
  id: autoIncrementId(),
  runId: text("run_id").notNull().unique(),
  threadId: text("thread_id").notNull().unique(),
  status: text("status")
    .$type<"queued" | "running" | "awaiting_human" | "approved" | "rejected" | "expired" | "failed">()
    .notNull()
    .default("queued"),
  callerId: integer("caller_id").references(() => agents.id, { onDelete: "set null" }),
  callerName: text("caller_name").notNull().default(""),
  kind: text("kind").notNull().default("discussion"),
  place: text("place").notNull().default("scrum"),
  agenda: text("agenda").notNull().default(""),
  participantIds: text("participant_ids", { mode: "json" }).$type<number[]>().notNull().default([]),
  /** The draft the human reviews; never shown as a held meeting. */
  draftTranscript: text("draft_transcript", { mode: "json" }).$type<MeetingLine[]>().notNull().default([]),
  subjects: text("subjects", { mode: "json" })
    .$type<{ key: string; label: string; raisedByAgentId: number }[]>()
    .notNull()
    .default([]),
  /** A resume decision queued by the API for the worker to apply. */
  pendingResume: text("pending_resume", { mode: "json" }).$type<unknown | null>(),
  stopReason: text("stop_reason"),
  /** The committed `meetings` row, once approved or rejected. */
  meetingId: integer("meeting_id").references(() => meetings.id, { onDelete: "set null" }),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  claimId: text("claim_id"),
  claimedAt: integer("claimed_at", { mode: "timestamp_ms" }),
  attempts: integer("attempts").notNull().default(0),
  createdAt: currentTimestampMs("created_at"),
  updatedAt: currentTimestampMs("updated_at"),
  completedAt: integer("completed_at", { mode: "timestamp_ms" }),
}, (t) => [
  index("meeting_runs_status_idx").on(t.status, t.createdAt),
  index("meeting_runs_expiry_idx").on(t.expiresAt),
]);
