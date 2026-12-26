import "server-only";
import { asc, eq } from "drizzle-orm";
import type { ActionResult } from "@/shared/result";
import { db } from "@/platform/db/client";
import { organizations } from "@/platform/db/schema/index";
import { validateOrganizationUnits, type OrganizationDTO } from "../domain/organizations";

function toDTO(row: { id: number; name: string; parentId: number | null }): OrganizationDTO {
  return { id: row.id, name: row.name, parentId: row.parentId };
}

/** Reads the `organizations` group hierarchy (flat rows; clients nest by parentId). */
export async function loadOrganizationUnits(): Promise<OrganizationDTO[]> {
  const rows = await db.select().from(organizations).orderBy(asc(organizations.name));
  return rows.map(toDTO);
}

/**
 * Whole-list replacement of the hierarchy inside one transaction: inserts new
 * rows first (client temp ids are mapped to real ids so children can point at
 * parents created in the same save), updates renamed/re-parented rows, then
 * removes deleted rows children-first (validation has already refused removals
 * that orphan a kept child or close a loop).
 */
export async function saveOrganizationUnits(input: unknown): Promise<ActionResult> {
  const validated = validateOrganizationUnits(input);
  if (!validated.organizations) return { ok: false, error: validated.error ?? "The organization list is invalid." };
  const next = validated.organizations;
  const current = await loadOrganizationUnits();
  const nextIds = new Set(next.map((entry) => entry.id));
  await db.transaction(async (tx) => {
    // Pass 1: every row exists with its final name; new rows start at top level.
    const idMap = new Map<number, number>();
    for (const entry of next) {
      const before = current.find((row) => row.id === entry.id);
      if (before) {
        idMap.set(entry.id, entry.id);
        if (before.name !== entry.name) {
          await tx.update(organizations)
            .set({ name: entry.name, updatedAt: new Date() })
            .where(eq(organizations.id, entry.id));
        }
      } else {
        const [inserted] = await tx.insert(organizations)
          .values({ name: entry.name, parentId: null })
          .returning({ id: organizations.id });
        idMap.set(entry.id, inserted.id);
      }
    }
    // Pass 2: wire the parents (real ids only) after all rows exist.
    for (const entry of next) {
      const before = current.find((row) => row.id === entry.id);
      const realId = idMap.get(entry.id)!;
      const parentId = entry.parentId === null ? null : (idMap.get(entry.parentId) ?? entry.parentId);
      if (before ? before.parentId !== parentId : parentId !== null) {
        await tx.update(organizations)
          .set({ parentId, updatedAt: new Date() })
          .where(eq(organizations.id, realId));
      }
    }
    // Pass 3: delete removed rows children-first so no surviving row ever points at a deleted id.
    let pending = current.filter((row) => !nextIds.has(row.id));
    while (pending.length > 0) {
      const pendingIds = new Set(pending.map((row) => row.id));
      const deletable = pending.filter((row) => row.parentId === null || !pendingIds.has(row.parentId));
      if (deletable.length === 0) break; // validation already refused cycles among removals
      for (const row of deletable) {
        await tx.delete(organizations).where(eq(organizations.id, row.id));
      }
      pending = pending.filter((row) => !deletable.some((entry) => entry.id === row.id));
    }
  });
  return { ok: true, data: null };
}
