import type { ActionResult } from "@/shared/result";
import type { ActingRole } from "../domain/project-policy";

export interface ViewPreference {
  saveView(role: ActingRole): Promise<void>;
}

export interface StaffingPolicyRepository {
  prepare(): Promise<void>;
  savePolicy(value: string): Promise<void>;
}

/** The selected board view is not an identity. It must never update a login or operator record. */
export async function setProjectRole(role: ActingRole, preference: ViewPreference): Promise<ActionResult<ActingRole>> {
  await preference.saveView(role);
  return { ok: true, data: role };
}

export async function saveProjectPolicy(maxProjectsPerStaff: number, repo: StaffingPolicyRepository): Promise<ActionResult> {
  await repo.prepare();
  await repo.savePolicy(JSON.stringify({ maxProjectsPerStaff }));
  return { ok: true, data: null };
}
