/**
 * The staffing-plan master: what `/staffing` edits and what the bot roster's
 * department validation reads. Stored in the `departments` table (the legacy
 * `assistant_settings.organizations` JSON blob was promoted into it once by
 * `features/workspace/infrastructure/department-backfill.ts`).
 *
 * Independent of the `organizations` hierarchy master on `/organization` —
 * the two concepts deliberately share no foreign key.
 */
export interface DepartmentDTO {
  /** Row id for persisted departments; negative values are unsaved client rows. */
  id: number;
  name: string;
  requiredBots: number;
}

export function validateDepartments(input: unknown): { departments?: DepartmentDTO[]; error?: string } {
  if (!Array.isArray(input) || input.length > 50) return { error: "Use no more than 50 departments." };
  const departments: DepartmentDTO[] = [];
  const ids = new Set<number>();
  const names = new Set<string>();
  for (const entry of input) {
    if (!entry || typeof entry !== "object") return { error: "One or more departments are invalid." };
    const raw = entry as Record<string, unknown>;
    if (typeof raw.id !== "number" || !Number.isSafeInteger(raw.id) || typeof raw.name !== "string" || typeof raw.requiredBots !== "number" || !Number.isInteger(raw.requiredBots)) {
      return { error: "One or more departments are invalid." };
    }
    const name = raw.name.trim();
    if (name.length < 2 || name.length > 60 || raw.requiredBots < 0 || raw.requiredBots > 200) {
      return { error: "Department names must be 2–60 characters and required bots must be between 0 and 200." };
    }
    if (ids.has(raw.id) || names.has(name.toLowerCase())) return { error: "Department IDs and names must be unique." };
    ids.add(raw.id);
    names.add(name.toLowerCase());
    departments.push({ id: raw.id, name, requiredBots: raw.requiredBots });
  }
  return { departments };
}
