import "server-only";
import { eq } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { canManageProject } from "../domain/project-policy";
import { buildProjectCreateLink, projectCreateRequiredFields, resolveLeadByName } from "../domain/creation";
import type { ToolAuthorizationPrincipal } from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";
import type { RimoraProjectCreateInput, RimoraProjectCreateResult } from "../domain/rimora-project-types";
import { assertRimoraApiEnabled, requireRimoraActiveAgent as requireActiveAgent, actingRoleForRank } from "@/features/tooling";
import { envSnapshot } from "@/platform/config/env";

export async function prepareRimoraProjectCreate(args: RimoraProjectCreateInput, principal: ToolAuthorizationPrincipal): Promise<RimoraProjectCreateResult> {
  assertRimoraApiEnabled();
  const actor = await requireActiveAgent(principal.agentId);
  const role = actingRoleForRank(actor.rank);
  if (!role) throw new ToolExecutionError("denied", "Only CTO, CEO, or IT Management may prepare a project creation.");
  const rule = canManageProject(role, { priorityLevel: args.priorityLevel, kind: args.kind });
  if (!rule.ok) throw new ToolExecutionError("denied", rule.error ?? "Your rank cannot open this project.");

  const warnings: string[] = [];
  const roster = await db
    .select({ id: s.agents.id, name: s.agents.name, tier: s.agents.tier, isRetired: s.agents.isRetired })
    .from(s.agents)
    .where(eq(s.agents.isRetired, false));
  const staffable = roster.filter((row) => row.tier !== "concierge" && row.tier !== "security");

  let leadId = args.leadId;
  if (leadId !== null) {
    const lead = staffable.find((row) => row.id === leadId);
    if (!lead) throw new ToolExecutionError("validation", "Choose an active, staffable lead bot.");
  } else if ((args.lead ?? "").trim()) {
    const match = resolveLeadByName(staffable, args.lead ?? "");
    if (match) {
      leadId = match.id;
    } else {
      warnings.push(`No roster match for team lead "${args.lead}"; the user can pick the lead in the form.`);
    }
  }

  const [existing] = await db
    .select({ code: s.projects.code, archivedAt: s.projects.archivedAt })
    .from(s.projects)
    .where(eq(s.projects.code, args.code ?? ""))
    .limit(1);
  if (existing && !existing.archivedAt && args.code) {
    warnings.push(`Project code ${args.code} is already in use; the user must choose another code in the form.`);
  }

  const env = envSnapshot();
  const link = buildProjectCreateLink({
    code: args.code ?? "",
    name: args.name ?? "",
    summary: args.summary ?? "",
    priorityLevel: args.priorityLevel,
    kind: args.kind,
    startDate: args.startDate ?? "",
    dueDate: args.dueDate ?? "",
    standupMin: args.standupMin,
    lead: args.lead ?? "",
    leadId,
    managementStyle: args.managementStyle,
    delegationWorkflowId: args.delegationWorkflowId,
  }, env);
  return {
    url: link.url,
    path: link.path,
    params: { ...link.query, ...(leadId !== null ? { leadId: String(leadId) } : {}) },
    required: projectCreateRequiredFields(envSnapshot()),
    warnings,
    hint:
      "Present url as a clickable link. The form is pre-filled with these proposed parameters; the user can edit anything, " +
      "submit to create the project, or cancel. Nothing is created until the form is submitted.",
  };
}
