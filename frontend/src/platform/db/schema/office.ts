import {
  integer,
  sqliteTable,
  primaryKey,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { autoIncrementId, currentTimestampMs } from "./common";
import { agents } from "./agents";

/** Catalogue of AI models the CEO can attach to a bot. */
export const appState = sqliteTable("app_state", {
  key: text("key").primaryKey(),
  value: text("value").notNull().default(""),
});

export const visitors = sqliteTable("visitors", {
  id: autoIncrementId(),
  fullName: text("full_name").notNull(),
  company: text("company").notNull().default(""),
  purpose: text("purpose").notNull(),
  hostId: integer("host_id").references(() => agents.id, { onDelete: "set null" }),
  badgeCode: text("badge_code").notNull(),
  checkedInAt: currentTimestampMs("checked_in_at"),
  checkedOutAt: integer("checked_out_at", { mode: "timestamp_ms" }),
  gender: text("gender").notNull().default("neutral"),
  accessCode: text("access_code"),
  accessExpiresAt: integer("access_expires_at", { mode: "timestamp_ms" }),
  lastTourAt: integer("last_tour_at", { mode: "timestamp_ms" }),
}, (t) => [uniqueIndex("visitors_access_code_unique_idx").on(t.accessCode)]);

export const assistantSettings = sqliteTable("assistant_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull().default(""),
  updatedAt: currentTimestampMs("updated_at"),
});

export const dressCodeDays = sqliteTable("dress_code_days", {
  date: text("date").primaryKey(),
  label: text("label").notNull(),
  style: text("style").notNull().default("standard"),
  updatedAt: currentTimestampMs("updated_at"),
});
