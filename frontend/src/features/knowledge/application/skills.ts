import type { ActionResult } from "@/shared/result";

export interface SkillDraft {
  id?: number | null;
  name: string;
  category: string;
  definition: string;
  /** Raw text of an uploaded SKILL.md; validated by the record helper, never trusted as a path. */
  skillFile?: string | null;
}

export interface SkillPorts<T> {
  /** Creates or updates through the existing record helper, which owns the field rules. */
  save(input: SkillDraft): Promise<ActionResult<T>>;
  remove(id: number): Promise<ActionResult>;
}

/** A new skill starts with an empty definition and the same validation as an update. */
export async function createSkill<T>(
  input: { name: string; category: string },
  ports: SkillPorts<T>,
): Promise<ActionResult<T>> {
  return ports.save({ name: input.name, category: input.category, definition: "" });
}

/** Creates a skill, or updates it in place when `id` is given. */
export async function upsertSkill<T>(input: SkillDraft, ports: SkillPorts<T>): Promise<ActionResult<T>> {
  return ports.save(input);
}

/** Removes a skill and every assignment of it; the bots and their other skills stay. */
export async function removeSkill<T>(id: number, ports: SkillPorts<T>): Promise<ActionResult> {
  return ports.remove(id);
}
