import "server-only";
import { asc, eq } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { agents, departments } from "@/platform/db/schema/index";
import { ensureDepartmentBackfill } from "./department-backfill";
import type { DepartmentDTO } from "../domain/departments";
import type { DepartmentWriter } from "../application/settings";

type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Row-level `departments` writer over an existing transaction; shared by the
 *  `/staffing` save action and the `rimora.config.update` MCP path. */
export function departmentWriter(tx: DbTx): DepartmentWriter {
  return {
    async insertDepartment(row) {
      await tx.insert(departments).values({ name: row.name, requiredBots: row.requiredBots });
    },
    async updateDepartment(id, row) {
      await tx.update(departments)
        .set({ name: row.name, requiredBots: row.requiredBots, updatedAt: new Date() })
        .where(eq(departments.id, id));
    },
    async removeDepartment(id) {
      // Detach any (retired) agents still anchored to the row before removing it.
      await tx.update(agents).set({ departmentId: null }).where(eq(agents.departmentId, id));
      await tx.delete(departments).where(eq(departments.id, id));
    },
    async renameDepartment(from, to) {
      await tx.update(agents).set({ department: to }).where(eq(agents.department, from));
    },
  };
}

function toDTO(row: { id: number; name: string; requiredBots: number }): DepartmentDTO {
  return { id: row.id, name: row.name, requiredBots: row.requiredBots };
}

/**
 * Reads the `departments` master. The first read in a process runs the one-time
 * legacy-plan backfill (JSON plan + roster-derived rows), so every consumer —
 * staffing page, agent console, MCP config, profile validation — sees the same
 * table contents.
 */
export async function loadDepartments(): Promise<DepartmentDTO[]> {
  await ensureDepartmentBackfill();
  const rows = await db.select().from(departments).orderBy(asc(departments.name));
  return rows.map(toDTO);
}

/** Backward-compatible repository shape used by the office/staff read models. */
export const workspaceDepartmentsRepository = { loadDepartments };
