import {
  index,
  integer,
  real,
  sqliteTable,
  primaryKey,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";
import { autoIncrementId, currentTimestampMs } from "./common";
import { agents } from "./agents";

/**
 * A human employee of the company, registered by the owner-CEO and linked 1:1 to the bot that
 * acts as their AI assistant. The employee is a distinct principal from the staff (owner-CEO)
 * session: separate table, separate cookie, separate guard, least privilege. The bot keeps
 * running unchanged; this row only says which human may see their workstation and talk to it.
 *
 * `employee_id` is a uuid v4 (lowercase). It is an identifier, not a secret; the password is
 * scrypt hash+salt and is never stored, logged or returned after the creation response.
 */
export const employeeAccounts = sqliteTable(
  "employee_accounts",
  {
    id: autoIncrementId(),
    agentId: integer("agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    employeeId: text("employee_id").notNull(),
    fullName: text("full_name").notNull(),
    gender: text("gender").notNull().default("neutral"), // neutral | female | male
    department: text("department").notNull().default(""),
    title: text("title").notNull().default(""),
    shirtColor: text("shirt_color").notNull().default("#3b82f6"),
    hairColor: text("hair_color").notNull().default("#352922"),
    accent: text("accent").notNull().default("#4fcb9b"),
    passwordHash: text("password_hash").notNull(),
    passwordSalt: text("password_salt").notNull(),
    mustChangePassword: integer("must_change_password", { mode: "boolean" }).notNull().default(true),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    createdById: integer("created_by_id").references(() => agents.id, { onDelete: "set null" }),
    createdAt: currentTimestampMs("created_at"),
    updatedAt: currentTimestampMs("updated_at"),
    lastSignInAt: integer("last_sign_in_at", { mode: "timestamp_ms" }),
  },
  (t) => [
    uniqueIndex("employee_accounts_employee_id_unique").on(t.employeeId),
    uniqueIndex("employee_accounts_agent_unique").on(t.agentId),
    index("employee_accounts_active_idx").on(t.isActive),
  ],
);

/** Opaque, revocable employee sessions; mirrors `auth_sessions` for a distinct principal. */
export const employeeSessions = sqliteTable(
  "employee_sessions",
  {
    id: text("id").primaryKey(),
    employeeAccountId: integer("employee_account_id")
      .notNull()
      .references(() => employeeAccounts.id, { onDelete: "cascade" }),
    userAgentHash: text("user_agent_hash").notNull().default(""),
    createdAt: currentTimestampMs("created_at"),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
  },
  (t) => [
    index("employee_sessions_account_idx").on(t.employeeAccountId),
    index("employee_sessions_expires_idx").on(t.expiresAt),
  ],
);

/** Persistent display preferences scoped to one authenticated employee account. */
export const employeeWorkstationPreferences = sqliteTable(
  "employee_workstation_preferences",
  {
    employeeAccountId: integer("employee_account_id")
      .primaryKey()
      .references(() => employeeAccounts.id, { onDelete: "cascade" }),
    showTasks: integer("show_tasks", { mode: "boolean" }).notNull().default(true),
    showManagement: integer("show_management", { mode: "boolean" }).notNull().default(true),
    showEmail: integer("show_email", { mode: "boolean" }).notNull().default(true),
    showSwarm: integer("show_swarm", { mode: "boolean" }).notNull().default(true),
    notificationThreshold: text("notification_threshold").notNull().default("all"), // all | urgent
    roomSizeMeters: integer("room_size_meters").notNull().default(5), // square room, 5–8 m
    fairyCount: integer("fairy_count").notNull().default(3), // local visual swarm, 1–6
    roomTheme: text("room_theme").notNull().default("mint"), // mint | sky | lilac | sunset
    roomItemsJson: text("room_items_json").notNull().default("null"), // Strictly parsed account-owned room item layout.
    displayContentJson: text("display_content_json").notNull().default("null"), // Bounded HTML/Mermaid shown only in sandboxed displays.
    updatedAt: currentTimestampMs("updated_at"),
  },
);

/** Server-controlled identity mapping; never stores Agent Swarm API or provider credentials. */
export const agentSwarmMappings = sqliteTable(
  "agent_swarm_mappings",
  {
    id: autoIncrementId(),
    employeeAccountId: integer("employee_account_id")
      .notNull()
      .references(() => employeeAccounts.id, { onDelete: "cascade" }),
    ratihAgentId: integer("ratih_agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    swarmAgentId: text("swarm_agent_id").notNull(),
    role: text("role").notNull().default("worker"), // lead | worker
    modelLabel: text("model_label").notNull().default(""),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    createdAt: currentTimestampMs("created_at"),
    updatedAt: currentTimestampMs("updated_at"),
  },
  (t) => [
    uniqueIndex("agent_swarm_mapping_external_active_unique_idx").on(t.swarmAgentId).where(sql`${t.isActive} = 1`),
    uniqueIndex("agent_swarm_mapping_employee_active_unique_idx").on(t.employeeAccountId).where(sql`${t.isActive} = 1`),
    index("agent_swarm_mapping_employee_idx").on(t.employeeAccountId, t.isActive),
    index("agent_swarm_mapping_ratih_idx").on(t.ratihAgentId, t.isActive),
  ],
);

/** Append-only evidence for advisory manager-to-employee swarm dispatches. */
export const employeeFallbackTasks = sqliteTable(
  "employee_fallback_tasks",
  {
    id: autoIncrementId(),
    createdByAccountId: integer("created_by_account_id").notNull().references(() => employeeAccounts.id, { onDelete: "cascade" }),
    createdByRatihAgentId: integer("created_by_ratih_agent_id").notNull().references(() => agents.id, { onDelete: "cascade" }),
    assignedAccountId: integer("assigned_account_id").notNull().references(() => employeeAccounts.id, { onDelete: "cascade" }),
    assignedRatihAgentId: integer("assigned_ratih_agent_id").notNull().references(() => agents.id, { onDelete: "cascade" }),
    department: text("department").notNull(),
    title: text("title").notNull(),
    details: text("details").notNull(),
    status: text("status").notNull().default("pending"), // pending | acknowledged | completed
    employeeResponse: text("employee_response").notNull().default(""),
    createdAt: currentTimestampMs("created_at"),
    updatedAt: currentTimestampMs("updated_at"),
    acknowledgedAt: integer("acknowledged_at", { mode: "timestamp_ms" }),
    completedAt: integer("completed_at", { mode: "timestamp_ms" }),
  },
  (t) => [
    index("employee_fallback_assigned_idx").on(t.assignedAccountId, t.status, t.createdAt),
    index("employee_fallback_department_idx").on(t.department, t.status, t.createdAt),
  ],
);

/** Append-only evidence for advisory manager-to-employee swarm dispatches. */
export const orchestrationEvents = sqliteTable(
  "orchestration_events",
  {
    id: autoIncrementId(),
    actorEmployeeAccountId: integer("actor_employee_account_id")
      .notNull()
      .references(() => employeeAccounts.id, { onDelete: "cascade" }),
    actorRatihAgentId: integer("actor_ratih_agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    targetRatihAgentId: integer("target_ratih_agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    externalTaskId: text("external_task_id"),
    action: text("action").notNull(), // mapping_created | mapping_revoked | model_configured | task_dispatched | task_observed | dispatch_refused | fallback_task_created | fallback_task_acknowledged | fallback_task_completed
    outcome: text("outcome").notNull().default(""), // bounded status/error category; no prompt/body
    createdAt: currentTimestampMs("created_at"),
  },
  (t) => [
    index("orchestration_events_actor_idx").on(t.actorEmployeeAccountId, t.createdAt),
    index("orchestration_events_target_idx").on(t.targetRatihAgentId, t.createdAt),
  ],
);

/** Append-only lifecycle events for employee accounts. Never updated, never deleted. */
export const employeeAccountEvents = sqliteTable(
  "employee_account_events",
  {
    id: autoIncrementId(),
    employeeAccountId: integer("employee_account_id")
      .notNull()
      .references(() => employeeAccounts.id, { onDelete: "cascade" }),
    /** ceo | employee | system — who caused the event. */
    actor: text("actor").notNull(),
    /** registered | password_reset | password_changed | signed_in | deactivated | reactivated */
    action: text("action").notNull(),
    detail: text("detail").notNull().default(""),
    createdAt: currentTimestampMs("created_at"),
  },
  (t) => [index("employee_events_account_idx").on(t.employeeAccountId, t.createdAt)],
);

/**
 * Live position of a signed-in employee on the office floor, heartbeated from their workstation
 * page. One row per account; stale rows (missed heartbeats) are ignored after `PRESENCE_TTL_MS`
 * and removed by the next upsert. Additive-only: never written by staff tooling, never read
 * outside the employee/staff presence routes.
 */
export const employeePresence = sqliteTable(
  "employee_presence",
  {
    employeeAccountId: integer("employee_account_id")
      .primaryKey()
      .references(() => employeeAccounts.id, { onDelete: "cascade" }),
    x: real("x").notNull(),
    z: real("z").notNull(),
    yaw: real("yaw").notNull(),
    moving: integer("moving", { mode: "boolean" }).notNull().default(false),
    botX: real("bot_x").notNull(),
    botZ: real("bot_z").notNull(),
    botYaw: real("bot_yaw").notNull(),
    updatedAt: currentTimestampMs("updated_at"),
  },
  (t) => [index("employee_presence_updated_idx").on(t.updatedAt)],
);
