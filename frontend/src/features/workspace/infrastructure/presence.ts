import "server-only";
import { and, eq, gt } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { agents, employeeAccounts, employeePresence } from "@/platform/db/schema/index";
import { PRESENCE_TTL_MS } from "../domain/presence";
import type { PresenceSample, RemotePresence } from "../domain/presence";

/** Upsert the caller's presence row (callers are authenticated employee sessions). */
export async function upsertPresence(accountId: number, sample: PresenceSample): Promise<void> {
  const now = new Date();
  await db
    .insert(employeePresence)
    .values({ employeeAccountId: accountId, ...sample, updatedAt: now })
    .onConflictDoUpdate({ target: employeePresence.employeeAccountId, set: { ...sample, updatedAt: now } });
}

/** Remove the caller's presence row (sign-out / tab close). */
export async function clearPresence(accountId: number): Promise<void> {
  await db.delete(employeePresence).where(eq(employeePresence.employeeAccountId, accountId));
}

/**
 * Live presences joined with the display fields the scene needs. Deactivated or deleted accounts
 * never appear (inner join on is_active = 1); rows older than the TTL are ignored.
 */
export async function getActivePresences({ excludeAccountId }: { excludeAccountId?: number } = {}): Promise<RemotePresence[]> {
  const cutoff = new Date(Date.now() - PRESENCE_TTL_MS);
  const rows = await db
    .select({
      key: employeePresence.employeeAccountId,
      fullName: employeeAccounts.fullName,
      gender: employeeAccounts.gender,
      department: employeeAccounts.department,
      title: employeeAccounts.title,
      shirtColor: employeeAccounts.shirtColor,
      hairColor: employeeAccounts.hairColor,
      accent: employeeAccounts.accent,
      botId: agents.id,
      botName: agents.name,
      x: employeePresence.x,
      z: employeePresence.z,
      yaw: employeePresence.yaw,
      moving: employeePresence.moving,
      botX: employeePresence.botX,
      botZ: employeePresence.botZ,
      botYaw: employeePresence.botYaw,
    })
    .from(employeePresence)
    .innerJoin(employeeAccounts, and(eq(employeeAccounts.id, employeePresence.employeeAccountId), eq(employeeAccounts.isActive, true)))
    .innerJoin(agents, eq(agents.id, employeeAccounts.agentId))
    .where(gt(employeePresence.updatedAt, cutoff));
  return excludeAccountId === undefined ? rows : rows.filter((row) => row.key !== excludeAccountId);
}
