import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/platform/db/client";
import {
  agents, assistantSettings, contextDocuments, employeeAccounts, financeEntries,
  meetings, projectActivity, projectStatusRequests, revenueEntries,
} from "@/platform/db/schema/index";
import { ensureSeed } from "@/features/workspace/server/seed-actions";
import { defaultOfficeLayout, normalizeOfficeLayout } from "@/features/workspace";
import type { AgentRemovalRepository } from "../application/removal";

/** Staff removal only. The RIMORA tool retires an agent and must not use this transaction. */
export const agentRemovalRepository: AgentRemovalRepository = {
  prepare: ensureSeed,
  async candidate(id) {
    const [agent] = await db.select({ id: agents.id, isOwner: agents.isOwner, isRetired: agents.isRetired })
      .from(agents).where(eq(agents.id, id)).limit(1);
    return agent;
  },
  async activeEmployee(id) {
    const [employee] = await db.select({ id: employeeAccounts.id, fullName: employeeAccounts.fullName })
      .from(employeeAccounts).where(and(eq(employeeAccounts.agentId, id), eq(employeeAccounts.isActive, true))).limit(1);
    return employee;
  },
  // Exact legacy snapshot writes (CR #62 §8), not a general history-editing port.
  async removeWithSnapshots(id) {
    await db.transaction(async (tx) => {
      // Freeze the name onto rows that predate the snapshot column, so the audit log can
      // still name this bot after `actor_id` is nulled by the delete.
      const [named] = await tx.select({ name: agents.name }).from(agents).where(eq(agents.id, id)).limit(1);
      if (named?.name) {
        const name = named.name;
        await tx.update(projectActivity).set({ actorName: name }).where(and(eq(projectActivity.actorId, id), eq(projectActivity.actorName, "")));
        await tx.update(projectStatusRequests).set({ requestedByName: name }).where(and(eq(projectStatusRequests.requestedById, id), eq(projectStatusRequests.requestedByName, "")));
        await tx.update(projectStatusRequests).set({ targetName: name }).where(and(eq(projectStatusRequests.targetId, id), eq(projectStatusRequests.targetName, "")));
        await tx.update(projectStatusRequests).set({ resolvedByName: name }).where(and(eq(projectStatusRequests.resolvedById, id), eq(projectStatusRequests.resolvedByName, "")));
        await tx.update(meetings).set({ callerName: name }).where(and(eq(meetings.callerId, id), eq(meetings.callerName, "")));
        await tx.update(contextDocuments).set({ authorName: name }).where(and(eq(contextDocuments.authorId, id), eq(contextDocuments.authorName, "")));
        await tx.update(financeEntries).set({ createdByName: name }).where(and(eq(financeEntries.createdById, id), eq(financeEntries.createdByName, "")));
        await tx.update(revenueEntries).set({ createdByName: name }).where(and(eq(revenueEntries.createdById, id), eq(revenueEntries.createdByName, "")));
      }
      await tx.delete(agents).where(eq(agents.id, id));
      const [setting] = await tx.select({ value: assistantSettings.value }).from(assistantSettings).where(eq(assistantSettings.key, "office_layout")).limit(1);
      if (!setting?.value) return;
      let layout = defaultOfficeLayout();
      try { layout = normalizeOfficeLayout(JSON.parse(setting.value)); } catch { /* reset malformed saved layout */ }
      const desks = { ...layout.desks };
      delete desks[String(id)];
      const value = JSON.stringify({ ...layout, desks });
      await tx.update(assistantSettings).set({ value, updatedAt: new Date() }).where(eq(assistantSettings.key, "office_layout"));
    });
  },
};
