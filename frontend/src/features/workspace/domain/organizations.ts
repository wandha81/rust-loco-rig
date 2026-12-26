/**
 * The `organizations` master: the group hierarchy shown on `/organization`
 * (escalation / reporting groups, optional `parentId`). Deliberately independent
 * of the `departments` staffing plan on `/staffing` — no foreign key between
 * the two concepts.
 */
export interface OrganizationDTO {
  /** Row id for persisted groups; negative values are unsaved client rows. */
  id: number;
  name: string;
  /** Parent group; null = top-level group. */
  parentId: number | null;
}

export function validateOrganizationUnits(input: unknown): { organizations?: OrganizationDTO[]; error?: string } {
  if (!Array.isArray(input) || input.length > 50) return { error: "Use no more than 50 organizations." };
  const organizations: OrganizationDTO[] = [];
  const ids = new Set<number>();
  const names = new Set<string>();
  for (const entry of input) {
    if (!entry || typeof entry !== "object") return { error: "One or more organizations are invalid." };
    const raw = entry as Record<string, unknown>;
    const parentId = raw.parentId === null ? null : raw.parentId;
    if (
      typeof raw.id !== "number" || !Number.isSafeInteger(raw.id) ||
      typeof raw.name !== "string" ||
      (parentId !== null && (typeof parentId !== "number" || !Number.isSafeInteger(parentId)))
    ) {
      return { error: "One or more organizations are invalid." };
    }
    const name = raw.name.trim();
    if (name.length < 2 || name.length > 60) {
      return { error: "Organization names must be 2–60 characters." };
    }
    if (ids.has(raw.id) || names.has(name.toLowerCase())) return { error: "Organization IDs and names must be unique." };
    ids.add(raw.id);
    names.add(name.toLowerCase());
    organizations.push({ id: raw.id, name, parentId });
  }
  // Structural rules over the final list: every parent must survive the save, and
  // the parentId links must not form a cycle.
  const byId = new Map(organizations.map((entry) => [entry.id, entry]));
  for (const entry of organizations) {
    if (entry.parentId !== null && !byId.has(entry.parentId)) {
      return { error: "Every parent organization must remain in the list." };
    }
    const seen = new Set<number>([entry.id]);
    let cursor = entry.parentId;
    while (cursor !== null) {
      if (seen.has(cursor)) return { error: "Organization parents must not form a loop." };
      seen.add(cursor);
      cursor = byId.get(cursor)?.parentId ?? null;
    }
  }
  return { organizations };
}
