import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { db } from "@/platform/db/client";
import {
  agents,
  assistantSettings,
  employeeAccountEvents,
  employeeAccounts,
  employeeSessions,
} from "@/platform/db/schema/index";
import { ensureSeed } from "@/features/workspace/server/seed-actions";
import { requireStaffAccess } from "@/features/identity";
import { hashPassword } from "@/platform/auth/password";
import type { EmployeeAccountAdminRow } from "@/features/employee/types";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.employee.infrastructure.admin");
const WORKSPACE_ID_KEY = "workspace_id";
const WORKSPACE_ID_PATTERN = /^RWS-[A-Z2-7]{8}$/;
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** The owner-CEO session, re-checked; null for anything else (including demo mode). */
async function requireOwnerCeo() {
  const access = await requireStaffAccess();
  if (access.mode !== "session") return null;
  const agent = access.session.agent;
  if (!agent.isOwner || agent.rank !== "ceo") return null;
  return access.session;
}

/** Append one lifecycle event; never updates or deletes anything. */
export async function appendEmployeeEvent(
  employeeAccountId: number,
  actor: "ceo" | "employee" | "system",
  action: "registered" | "password_reset" | "password_changed" | "signed_in" | "deactivated" | "reactivated",
  detail = "",
): Promise<void> {
  try {
    await db.insert(employeeAccountEvents).values({
      employeeAccountId,
      actor,
      action,
      detail: detail.slice(0, 300),
    });
  } catch (err) {
    log.error("employee_account_event_could_not_be_recorded", { error: err });
  }
}

/** The public, non-secret workspace identifier, created once and then stable. */
export async function getWorkspaceId(): Promise<string> {
  await ensureSeed();
  const [row] = await db.select({ value: assistantSettings.value }).from(assistantSettings)
    .where(eq(assistantSettings.key, WORKSPACE_ID_KEY)).limit(1);
  const existing = row?.value?.trim();
  if (existing && WORKSPACE_ID_PATTERN.test(existing)) return existing;

  // Create-if-absent; two concurrent first hits race and the loser reads the winner's row.
  const created = `RWS-${Array.from(randomBytes(8), (b) => BASE32[b % 32]).join("")}`;
  try {
    await db.insert(assistantSettings).values({ key: WORKSPACE_ID_KEY, value: created }).onConflictDoNothing();
  } catch (err) {
    log.error("workspace_id_could_not_be_persisted", { error: err });
  }
  const [again] = await db.select({ value: assistantSettings.value }).from(assistantSettings)
    .where(eq(assistantSettings.key, WORKSPACE_ID_KEY)).limit(1);
  const value = again?.value?.trim();
  return value && WORKSPACE_ID_PATTERN.test(value) ? value : created;
}

/** Human-typable one-time password: XXXX-XXXX-XXXX from an unambiguous 32-char alphabet. */
export function generateInitialPassword(): string {
  const bytes = randomBytes(12);
  const chars = Array.from(bytes, (b) => BASE32[b % 32]);
  return `${chars.slice(0, 4).join("")}-${chars.slice(4, 8).join("")}-${chars.slice(8, 12).join("")}`;
}

const nameHasControlChars = (value: string) => /[\x00-\x1f\x7f]/.test(value);
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

export type RegisterEmployeeResult =
  | { ok: true; employeeId: string; initialPassword: string; fullName: string; botName: string }
  | { ok: false; error: string };

export interface RegisterEmployeeInput {
  agentId: number;
  fullName: string;
  gender: string;
  department?: string;
  title?: string;
  accent?: string;
}

/** Register a human employee, bind them 1:1 to a bot, mint one-time credentials. */
export async function registerEmployee(input: RegisterEmployeeInput): Promise<RegisterEmployeeResult> {
  const session = await requireOwnerCeo();
  if (!session) return { ok: false, error: "Only the owner-CEO may register an employee." };

  const agentId = Number(input.agentId);
  const fullName = (input.fullName ?? "").trim();
  const gender = (input.gender ?? "neutral").trim();
  const department = (input.department ?? "").trim().slice(0, 80);
  const title = (input.title ?? "").trim().slice(0, 120);
  const accent = HEX_COLOR.test(input.accent ?? "") ? input.accent!.toLowerCase() : "#4fcb9b";

  if (!Number.isInteger(agentId)) return { ok: false, error: "Pick a bot for this employee." };
  if (fullName.length < 2 || fullName.length > 120 || nameHasControlChars(fullName)) {
    return { ok: false, error: "Enter the employee's full name (2–120 characters)." };
  }
  if (!["neutral", "female", "male"].includes(gender)) return { ok: false, error: "Pick a valid gender." };
  if (department && nameHasControlChars(department)) return { ok: false, error: "The department looks invalid." };
  if (title && nameHasControlChars(title)) return { ok: false, error: "The title looks invalid." };

  await ensureSeed();
  const [bot] = await db.select({ id: agents.id, name: agents.name, title: agents.title, isRetired: agents.isRetired })
    .from(agents).where(eq(agents.id, agentId)).limit(1);
  if (!bot) return { ok: false, error: "That bot no longer exists." };
  if (bot.isRetired) return { ok: false, error: "That bot is retired and cannot be assigned." };

  const [bound] = await db.select({ id: employeeAccounts.id }).from(employeeAccounts)
    .where(eq(employeeAccounts.agentId, agentId)).limit(1);
  if (bound) return { ok: false, error: `${bot.name} is already bound to an employee.` };

  const employeeId = randomUUID();
  const initialPassword = generateInitialPassword();
  const { hash, salt } = hashPassword(initialPassword);
  const [created] = await db.insert(employeeAccounts).values({
    agentId: bot.id,
    employeeId,
    fullName,
    gender,
    department,
    title: title || bot.title,
    accent,
    shirtColor: accent,
    hairColor: "#352922",
    passwordHash: hash,
    passwordSalt: salt,
    mustChangePassword: true,
    isActive: true,
    createdById: session.agent.id,
  }).returning({ id: employeeAccounts.id });

  await appendEmployeeEvent(
    created!.id,
    "ceo",
    "registered",
    `Registered against ${bot.name} (bot #${bot.id}) by ${session.agent.name}.`,
  );
  return { ok: true, employeeId, initialPassword, fullName, botName: bot.name };
}

export type ResetEmployeePasswordResult =
  | { ok: true; employeeId: string; initialPassword: string; fullName: string }
  | { ok: false; error: string };

/** Reset credentials: new one-time password, must-change on next sign-in, all sessions revoked. */
export async function resetEmployeePassword(accountId: number): Promise<ResetEmployeePasswordResult> {
  const session = await requireOwnerCeo();
  if (!session) return { ok: false, error: "Only the owner-CEO may reset an employee password." };
  if (!Number.isInteger(accountId)) return { ok: false, error: "Invalid account." };

  const [account] = await db.select({ id: employeeAccounts.id, employeeId: employeeAccounts.employeeId, fullName: employeeAccounts.fullName })
    .from(employeeAccounts).where(eq(employeeAccounts.id, accountId)).limit(1);
  if (!account) return { ok: false, error: "That employee account no longer exists." };

  const initialPassword = generateInitialPassword();
  const { hash, salt } = hashPassword(initialPassword);
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.update(employeeAccounts)
      .set({ passwordHash: hash, passwordSalt: salt, mustChangePassword: true, updatedAt: now })
      .where(eq(employeeAccounts.id, account.id));
    await tx.update(employeeSessions).set({ revokedAt: now })
      .where(and(eq(employeeSessions.employeeAccountId, account.id), isNull(employeeSessions.revokedAt)));
  });
  await appendEmployeeEvent(account.id, "ceo", "password_reset", `Password reset by ${session.agent.name}; live sessions revoked.`);
  return { ok: true, employeeId: account.employeeId, initialPassword, fullName: account.fullName };
}

/** Deactivate or reactivate an account; deactivation revokes every live session atomically. */
export async function setEmployeeActive(accountId: number, active: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  const session = await requireOwnerCeo();
  if (!session) return { ok: false, error: "Only the owner-CEO may change employee access." };
  if (!Number.isInteger(accountId)) return { ok: false, error: "Invalid account." };

  const [account] = await db.select({ id: employeeAccounts.id, fullName: employeeAccounts.fullName })
    .from(employeeAccounts).where(eq(employeeAccounts.id, accountId)).limit(1);
  if (!account) return { ok: false, error: "That employee account no longer exists." };

  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.update(employeeAccounts).set({ isActive: active, updatedAt: now }).where(eq(employeeAccounts.id, account.id));
    if (!active) {
      await tx.update(employeeSessions).set({ revokedAt: now })
        .where(and(eq(employeeSessions.employeeAccountId, account.id), isNull(employeeSessions.revokedAt)));
    }
  });
  await appendEmployeeEvent(
    account.id,
    "ceo",
    active ? "reactivated" : "deactivated",
    `${active ? "Reactivated" : "Deactivated"} by ${session.agent.name}.`,
  );
  return { ok: true };
}

/** Read-only admin listing for the /account and /agents consoles. */
export async function listEmployeeAccounts(): Promise<EmployeeAccountAdminRow[]> {
  await ensureSeed();
  const rows = await db.select({
    id: employeeAccounts.id,
    employeeId: employeeAccounts.employeeId,
    fullName: employeeAccounts.fullName,
    gender: employeeAccounts.gender,
    department: employeeAccounts.department,
    title: employeeAccounts.title,
    accent: employeeAccounts.accent,
    isActive: employeeAccounts.isActive,
    mustChangePassword: employeeAccounts.mustChangePassword,
    lastSignInAt: employeeAccounts.lastSignInAt,
    createdAt: employeeAccounts.createdAt,
    botId: agents.id,
    botName: agents.name,
    botTitle: agents.title,
    botRoom: agents.room,
    botIsRetired: agents.isRetired,
  })
    .from(employeeAccounts)
    .innerJoin(agents, eq(agents.id, employeeAccounts.agentId))
    .orderBy(desc(employeeAccounts.createdAt), desc(employeeAccounts.id));

  const sessionCounts = await db.select({
    employeeAccountId: employeeSessions.employeeAccountId,
  }).from(employeeSessions)
    .where(and(isNull(employeeSessions.revokedAt), gt(employeeSessions.expiresAt, new Date())));
  const countByAccount = new Map<number, number>();
  for (const row of sessionCounts) {
    countByAccount.set(row.employeeAccountId, (countByAccount.get(row.employeeAccountId) ?? 0) + 1);
  }

  return rows.map((row) => ({
    id: row.id,
    employeeId: row.employeeId,
    fullName: row.fullName,
    gender: row.gender,
    department: row.department,
    title: row.title,
    accent: row.accent,
    isActive: row.isActive,
    mustChangePassword: row.mustChangePassword,
    lastSignInAt: row.lastSignInAt ? new Date(Number(row.lastSignInAt)).toISOString() : null,
    createdAt: new Date(Number(row.createdAt)).toISOString(),
    activeSessions: countByAccount.get(row.id) ?? 0,
    bot: { id: row.botId, name: row.botName, title: row.botTitle, room: row.botRoom, isRetired: row.botIsRetired },
  }));
}

/** Unretired bots not yet bound to an employee (registration candidates). */
export async function listUnboundBots(): Promise<{ id: number; name: string; title: string; room: string }[]> {
  await ensureSeed();
  const [roster, bound] = await Promise.all([
    db.select({ id: agents.id, name: agents.name, title: agents.title, room: agents.room })
      .from(agents).where(eq(agents.isRetired, false)).orderBy(agents.sortOrder, agents.id),
    db.select({ agentId: employeeAccounts.agentId }).from(employeeAccounts),
  ]);
  const taken = new Set(bound.map((row) => row.agentId));
  return roster.filter((agent) => !taken.has(agent.id));
}

/** Everything the /account and /agents consoles need: who may manage, the workspace id, the rows. */
export async function getEmployeeAdminContext(): Promise<{
  canManage: boolean;
  workspaceId: string;
  accounts: EmployeeAccountAdminRow[];
}> {
  const [session, workspaceId, accounts] = await Promise.all([
    requireOwnerCeo(),
    getWorkspaceId(),
    listEmployeeAccounts(),
  ]);
  return { canManage: Boolean(session), workspaceId, accounts };
}


export const employeeAdminRepository = {
  register: registerEmployee,
  reset: resetEmployeePassword,
  setActive: setEmployeeActive,
};
