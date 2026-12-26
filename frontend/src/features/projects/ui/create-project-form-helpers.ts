import { type ActingRole } from "@/features/projects";
import { DEFAULT_MANAGEMENT_STYLE, type ManagementStyleKey } from "@/shared/management-style";;
import { minutesToTime, type ProjectCreateInitial } from "../domain/creation";
import { type ProjectKind } from "../domain/project-policy";

/**
 * Shared leaves for the create-project form: the UTC day-offset
 * helper and the initial form seeding. Extracted verbatim (slice 4ay).
 */
export const dayOffset = (days: number) => {
  const date = new Date();
  date.setUTCHours(12, 0, 0, 0);
  return new Date(date.getTime() + days * 86_400_000).toISOString().slice(0, 10);
};
export function initialForm(role: ActingRole, initial: ProjectCreateInitial | undefined, leadIds: Set<number>) {
  // A lead name in the prefill resolves against the roster the form can offer.
  let leadId = "";
  if (initial?.leadId && leadIds.has(initial.leadId)) leadId = String(initial.leadId);
  return {
    code: initial?.code ?? "",
    name: initial?.name ?? "",
    summary: initial?.summary ?? "",
    priorityLevel: initial?.priorityLevel ?? (role === "cto" ? 2 : 3),
    kind: initial?.kind ?? ("feature" as ProjectKind),
    managementStyle: initial?.managementStyle ?? (DEFAULT_MANAGEMENT_STYLE as ManagementStyleKey),
    startDate: initial?.startDate ?? dayOffset(0),
    dueDate: initial?.dueDate ?? dayOffset(30),
    standup: initial?.standup ?? minutesToTime(9 * 60 + 30),
    leadId,
    delegationWorkflowId: initial?.delegationWorkflowId ? String(initial.delegationWorkflowId) : "",
    deliveryMode: "NEW" as "NEW" | "ENHANCEMENT" | "BUG_FIX",
  };
}
