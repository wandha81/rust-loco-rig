import { ENTERPRISE_SCOPES, type EnterpriseScope } from "./enterprise-types";

export { ENTERPRISE_SCOPES };
export type { EnterpriseScope };

export const CLEAN_CONFIRM_PHRASE = "CLEAN START";

export function cleanStartHasWork(scope: EnterpriseScope, activeProjects: number, retireableStaff: number): boolean {
  return Number.isInteger(activeProjects) && activeProjects >= 0 && Number.isInteger(retireableStaff) && retireableStaff >= 0 &&
    (activeProjects > 0 || (scope === "clean_enterprise" && retireableStaff > 0));
}

/** Pure validation shared by the server action and tests. */
export function validateCleanStartInput(input: unknown): { scope: EnterpriseScope } | null {
  if (!input || typeof input !== "object") return null;
  const value = input as { scope?: unknown; confirm?: unknown };
  if (typeof value.scope !== "string" || !ENTERPRISE_SCOPES.includes(value.scope as EnterpriseScope)) return null;
  if (typeof value.confirm !== "string" || value.confirm.trim().toUpperCase() !== CLEAN_CONFIRM_PHRASE) return null;
  return { scope: value.scope as EnterpriseScope };
}
