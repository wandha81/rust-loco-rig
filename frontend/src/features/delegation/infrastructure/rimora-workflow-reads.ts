import "server-only";
import { listWorkflows } from "@/features/workflows/server/definition-actions";
import { PROJECT_DELEGATION_DEFAULT_WORKFLOW_SLUG, PROJECT_DELEGATION_PRIORITY1_WORKFLOW_SLUG } from "@/features/workflows";
import { UNIFIED_DELEGATION_OTEL } from "@/features/workflows";
import { assertRimoraApiEnabled } from "@/features/tooling";

/** How (or whether) a delegation kickoff may execute a workflow definition. Mirrors
 * `selectProjectDelegationRuntime`: the seeded templates run the kickoff profile (the Unified
 * template additionally opts its project into the unified lifecycle per-project); anything else
 * is display/planning data and fails closed. */
function workflowExecutionNote(slug: string | null): string {
  if (slug === UNIFIED_DELEGATION_OTEL.slug) {
    return "Kickoff-executable; selecting this template for a project also opts that project into the unified delegation lifecycle (TDD/RAG StateGraph with human gates and OTel tracing) per-project, without the global UNIFIED_DELEGATION_GRAPH_ENABLED flag.";
  }
  if (slug === PROJECT_DELEGATION_PRIORITY1_WORKFLOW_SLUG) {
    return "Kickoff-executable gated-assistant profile; the default template for Priority 1 projects.";
  }
  if (slug === PROJECT_DELEGATION_DEFAULT_WORKFLOW_SLUG || slug === "project-delegation-kickoff") {
    return "Kickoff-executable SDLC profile.";
  }
  return "Display/planning definition only — no executable runtime profile is configured for this workflow, so a delegation kickoff on it fails closed.";
}

export async function listRimoraWorkflows() {
  assertRimoraApiEnabled();
  const workflows = await listWorkflows();
  return workflows.map((workflow) => ({
    id: workflow.id,
    slug: workflow.slug,
    name: workflow.name,
    description: workflow.description.slice(0, 500),
    category: workflow.category,
    isTemplate: workflow.isTemplate,
    nodeCount: workflow.graph.nodes.length,
    nodeKinds: [...new Set(workflow.graph.nodes.map((node) => node.data.kind))].sort(),
    execution: workflowExecutionNote(workflow.slug),
  }));
}
