import type { Metadata } from "next";
import CreateProjectView from "@/features/projects/ui/CreateProjectView";
import { agentRosterRepository } from "@/features/agents";
import { getActingRole } from "@/features/identity";
import { normalizeProjectCreateQuery, resolveLeadByName } from "@/features/projects";
import { staffableAgents } from "@/features/projects";
import { listWorkflows } from "@/features/workflows/server/definition-actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Create project" };

/**
 * `/project/new` — the create-project hand-off page.
 *
 * Reached from the dashboard's "New project" button or, primarily, from a chat link built by
 * the `rimora.projects.create` MCP tool with pre-populated parameters (`?name=…&dueDate=…`).
 * The query only pre-fills the shared form — every value stays editable, Cancel leaves
 * without creating anything, and submission goes through the `createProject` action with its
 * full validation and role rules.
 */
export default async function CreateProjectPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [query, agents, role, workflows] = await Promise.all([
    searchParams,
    agentRosterRepository.listRoster(),
    getActingRole(),
    listWorkflows(),
  ]);
  const initial = normalizeProjectCreateQuery(query);
  // A prefill lead name resolves against the staffable roster the form can offer.
  if (!initial.leadId && initial.lead) {
    const match = resolveLeadByName(staffableAgents(agents), initial.lead);
    if (match) initial.leadId = match.id;
  }
  return <CreateProjectView role={role} agents={agents} workflows={workflows} initial={initial} />;
}
