import { type AnySQLiteColumn, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { autoIncrementId, currentTimestampMs } from "./common";

/**
 * Master data for the two independent organization concepts (deliberately no FK
 * between them — see the department/org split decision):
 *
 * - `departments`  — the staffing plan shown on `/staffing` (planned headcount
 *   per department). Replaces the legacy `assistant_settings.organizations` JSON
 *   blob; the one-time backfill in `seed/master-data.ts` copies existing rows.
 * - `organizations` — the group hierarchy shown on `/organization` (escalation /
 *   reporting groups, optional `parentId`). Starts empty; nothing backfills it.
 */
export const departments = sqliteTable("departments", {
  id: autoIncrementId(),
  /** Department name; also the denormalized `agents.department` display text. */
  name: text("name").notNull().unique(),
  /** Planned headcount for the department (the legacy plan's `requiredBots`). */
  requiredBots: integer("required_bots").notNull().default(0),
  createdAt: currentTimestampMs("created_at"),
  updatedAt: currentTimestampMs("updated_at"),
});

export const organizations = sqliteTable("organizations", {
  id: autoIncrementId(),
  /** Group name; unique so the hierarchy reads unambiguously. */
  name: text("name").notNull().unique(),
  /** Parent group for the hierarchy; null = top-level group. */
  parentId: integer("parent_id").references((): AnySQLiteColumn => organizations.id, { onDelete: "set null" }),
  createdAt: currentTimestampMs("created_at"),
  updatedAt: currentTimestampMs("updated_at"),
});
