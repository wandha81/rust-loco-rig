import {
  index,
  integer,
  sqliteTable,
  primaryKey,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";
import { autoIncrementId, currentTimestampMs } from "./common";
import { agents } from "./agents";

/** One shared, case-folded workspace login. Password material never leaves the server. */
export const authUsers = sqliteTable("auth_users", {
  id: autoIncrementId(),
  agentId: integer("agent_id").references(() => agents.id, { onDelete: "set null" }),
  enterpriseName: text("enterprise_name").notNull().default("RADOF-Ai"),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  passwordSalt: text("password_salt").notNull(),
  mustChangePassword: integer("must_change_password", { mode: "boolean" }).notNull().default(false),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  isOperator: integer("is_operator", { mode: "boolean" }).notNull().default(false),
  createdAt: currentTimestampMs("created_at"),
  updatedAt: currentTimestampMs("updated_at"),
  lastSignInAt: integer("last_sign_in_at", { mode: "timestamp_ms" }),
}, (t) => [
  index("auth_users_agent_idx").on(t.agentId),
  uniqueIndex("auth_users_single_operator_idx").on(t.isOperator).where(sql`${t.isOperator} = 1`),
]);

/** Opaque, revocable staff sessions; the cookie value is only `id`. */
export const authSessions = sqliteTable("auth_sessions", {
  id: text("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => authUsers.id, { onDelete: "cascade" }),
  createdAt: currentTimestampMs("created_at"),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
  userAgentHash: text("user_agent_hash").notNull().default(""),
}, (t) => [
  index("auth_sessions_user_idx").on(t.userId),
  index("auth_sessions_expires_idx").on(t.expiresAt),
]);

/** Durable fixed-window rate-limit counters. Keys are SHA-256 digests, never raw identities. */
export const rateLimitBuckets = sqliteTable("rate_limit_buckets", {
  keyHash: text("key_hash").primaryKey(),
  windowStartedAt: integer("window_started_at", { mode: "timestamp_ms" }).notNull(),
  count: integer("count").notNull().default(0),
  updatedAt: currentTimestampMs("updated_at"),
}, (t) => [index("rate_limit_buckets_updated_idx").on(t.updatedAt)]);

/** Append-only record of a CEO-started clean enterprise transition. */
export const enterpriseResets = sqliteTable("enterprise_resets", {
  id: autoIncrementId(),
  mode: text("mode").notNull(),
  scope: text("scope").notNull(),
  note: text("note").notNull().default(""),
  actorId: integer("actor_id").references(() => agents.id, { onDelete: "set null" }),
  actorName: text("actor_name").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (t) => [index("enterprise_resets_created_idx").on(t.createdAt)]);
