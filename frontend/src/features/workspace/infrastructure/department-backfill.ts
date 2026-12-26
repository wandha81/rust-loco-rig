import { eq, sql } from "drizzle-orm";
import { agents, assistantSettings, departments } from "@/platform/db/schema/index";
import { db } from "@/platform/db/client";

/**
 * One-time, idempotent promotion of the legacy organization plan into the
 * `departments` master table (the department/org master-data split):
 *
 * 1. Copies valid entries from the `assistant_settings.organizations` JSON blob
 *    (the plan rows staff had already saved).
 * 2. Ensures every distinct department name of an active agent exists as a row
 *    (derived `requiredBots` = the active headcount, mirroring the old read
 *    fallback), so no workspace loses its plan.
 * 3. Anchors `agents.departmentId` to the matching row by name; the text
 *    `agents.department` stays the canonical display name.
 *
 * Plan values win over derived counts for missing rows; existing rows are never
 * overwritten (user edits in the master survive re-runs). The legacy JSON blob
 * is left in place — readers no longer consult it.
 */

type PlanEntry = { name: string; requiredBots: number };

function parseLegacyPlan(value: string | null | undefined): PlanEntry[] {
  if (!value) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const entries: PlanEntry[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== "object") continue;
    const rawName = (item as { name?: unknown }).name;
    const name = typeof rawName === "string" ? rawName.trim() : "";
    if (name.length < 2 || name.length > 60) continue;
    const rawBots = (item as { requiredBots?: unknown }).requiredBots;
    const requiredBots =
      typeof rawBots === "number" && Number.isFinite(rawBots)
        ? Math.max(0, Math.min(999, Math.trunc(rawBots)))
        : 0;
    entries.push({ name, requiredBots });
  }
  return entries;
}

async function run(): Promise<void> {
  // Deferred: the backfill starts as a reader, so a no-op run never takes the write
  // lock. A BEGIN IMMEDIATE here raced the concurrent context/skill seeds'
  // autocommit inserts (Promise.all in convene-read-model), and the driver's
  // synchronous busy-wait froze the event loop for the full 5s timeout.
  await db.transaction(
    async (tx) => {
      const planRow = await tx
        .select({ value: assistantSettings.value })
        .from(assistantSettings)
        .where(eq(assistantSettings.key, "organizations"))
        .limit(1);
      const plan = parseLegacyPlan(planRow[0]?.value);

      // Derived defaults from the live roster first; saved plan rows override them.
      const active = await tx
        .select({ department: agents.department, n: sql<number>`count(*)` })
        .from(agents)
        .where(eq(agents.isRetired, false))
        .groupBy(agents.department);
      const desired = new Map<string, number>();
      for (const row of active) {
        const name = row.department.trim();
        if (name) desired.set(name, Number(row.n) || 0);
      }
      for (const entry of plan) desired.set(entry.name, entry.requiredBots);

      if (desired.size > 0) {
        await tx
          .insert(departments)
          .values([...desired].map(([name, requiredBots]) => ({ name, requiredBots })))
          .onConflictDoNothing();
      }

      // Reconcile agents to rows by name (idempotent; only changed rows are written).
      const departmentRows = await tx.select({ id: departments.id, name: departments.name }).from(departments);
      const idByName = new Map(departmentRows.map((row) => [row.name, row.id]));
      const agentRows = await tx
        .select({ id: agents.id, department: agents.department, departmentId: agents.departmentId })
        .from(agents);
      for (const agent of agentRows) {
        const name = agent.department.trim();
        const wanted = name ? (idByName.get(name) ?? null) : null;
        if ((agent.departmentId ?? null) !== wanted) {
          await tx.update(agents).set({ departmentId: wanted }).where(eq(agents.id, agent.id));
        }
      }
    },
    { behavior: "deferred" },
  );
}

let memo: Promise<void> | null = null;

/** Memoized backfill; failures clear the memo so the next caller retries. */
export function ensureDepartmentBackfill(): Promise<void> {
  if (!memo) {
    memo = run().catch((error) => {
      memo = null;
      throw error;
    });
  }
  return memo;
}

/** Clears the memo after an explicit enterprise-mode transition. */
export function resetDepartmentBackfillMemo(): void {
  memo = null;
}
