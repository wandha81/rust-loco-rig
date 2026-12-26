import type { ActionResult } from "@/shared/result";
import type { DressCodeDTO } from "../domain/dress-code";
import type { DepartmentDTO } from "../domain/departments";

/** Row-level writes for the `departments` master; implemented over a transaction. */
export interface DepartmentWriter {
  insertDepartment(row: DepartmentDTO): Promise<void>;
  updateDepartment(id: number, row: DepartmentDTO): Promise<void>;
  removeDepartment(id: number): Promise<void>;
  /** Renames the denormalized `agents.department` text (row id stays stable). */
  renameDepartment(from: string, to: string): Promise<void>;
}

export interface SettingsRepository {
  prepare(): Promise<void>;
  currentDepartments(): Promise<DepartmentDTO[]>;
  /** Distinct department names of the active roster — the occupied-deletion guard. */
  activeDepartments(): Promise<string[]>;
  transaction(write: (tx: DepartmentWriter) => Promise<void>): Promise<void>;
  upsertDay(day: DressCodeDTO): Promise<void>;
  removeDay(date: string): Promise<void>;
}

/**
 * Applies a whole-list replacement of the departments master inside `tx`:
 * inserts new rows, updates changed rows (renames also sync the roster text),
 * removes deleted rows (refused while active bots still sit in them), and
 * clears `agents.departmentId` for removed rows. Shared by the `/staffing`
 * save action and the `rimora.config.update` MCP path so both guards match.
 */
export async function applyDepartmentChanges(
  current: DepartmentDTO[],
  next: DepartmentDTO[],
  active: string[],
  tx: DepartmentWriter,
): Promise<ActionResult> {
  const refusal = refuseOccupiedRemovals(current, next, active);
  if (refusal) return refusal;
  const nextIds = new Set(next.map((department) => department.id));
  for (const row of next) {
    const before = current.find((department) => department.id === row.id);
    if (!before) {
      await tx.insertDepartment(row);
      continue;
    }
    if (before.name !== row.name) {
      await tx.updateDepartment(row.id, row);
      await tx.renameDepartment(before.name, row.name);
    } else if (before.requiredBots !== row.requiredBots) {
      await tx.updateDepartment(row.id, row);
    }
  }
  for (const removed of current.filter((department) => !nextIds.has(department.id))) {
    await tx.removeDepartment(removed.id);
  }
  return { ok: true, data: null };
}

/** Refusals for removals that would orphan active bots; null when the list may proceed. */
export function refuseOccupiedRemovals(
  current: DepartmentDTO[],
  next: DepartmentDTO[],
  active: string[],
): ActionResult | null {
  const nextIds = new Set(next.map((department) => department.id));
  for (const removed of current.filter((department) => !nextIds.has(department.id))) {
    if (active.includes(removed.name)) {
      return { ok: false, error: `Move ${removed.name} bots to another department before removing it.` };
    }
  }
  return null;
}

export async function saveDepartments(next: DepartmentDTO[], repo: SettingsRepository): Promise<ActionResult> {
  await repo.prepare();
  const [current, active] = await Promise.all([repo.currentDepartments(), repo.activeDepartments()]);
  // Refusals happen before any transaction opens, matching the legacy plan-save contract.
  const refusal = refuseOccupiedRemovals(current, next, active);
  if (refusal) return refusal;
  let outcome: ActionResult = { ok: true, data: null };
  await repo.transaction(async (tx) => {
    outcome = await applyDepartmentChanges(current, next, active, tx);
  });
  return outcome;
}

export async function saveDressCodeDay(day: DressCodeDTO, repo: SettingsRepository): Promise<ActionResult> {
  await repo.prepare();
  await repo.upsertDay(day);
  return { ok: true, data: null };
}

export async function removeDressCodeDay(date: string, repo: SettingsRepository): Promise<ActionResult> {
  await repo.prepare();
  await repo.removeDay(date);
  return { ok: true, data: null };
}
