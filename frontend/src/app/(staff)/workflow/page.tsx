import type { Metadata } from "next";
import WorkflowView, { type WorkflowFocus } from "@/features/workflows/ui/WorkflowView";
import { configuredDelegationWorkflow } from "@/features/delegation/infrastructure/project-delegation";
import { getWorkflow, listWorkflows } from "@/features/workflows/server/definition-actions";
import type { WorkflowDTO } from "@/features/workflows";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Workflow diagrams" };

/**
 * React Flow visualisation of the orchestration patterns in RIMORA. Definitions are read
 * from `workflow_definitions`; templates are seeded once and every saved or imported edit
 * is a normal database row.
 *
 * `?project=…` scopes the page to the single LangChain/DeepAgents delegation workflow
 * configured during that project's creation — the same node-based editor and interactive
 * canvas, showing only that workflow. `?workflow=…` scopes it to one stored definition.
 */
export default async function WorkflowPage({
  searchParams,
}: {
  searchParams: Promise<{ workflow?: string; project?: string }>;
}) {
  const params = await searchParams;

  const requestedProject = Number(params.project);
  if (Number.isInteger(requestedProject) && requestedProject > 0) {
    const configured = await configuredDelegationWorkflow(requestedProject);
    return renderScoped(configured.workflow, {
      projectId: requestedProject,
      projectCode: configured.project?.code ?? "",
      projectName: configured.project?.name ?? "",
      source: configured.source,
      scope: "project",
    });
  }

  const requestedWorkflow = Number(params.workflow);
  if (Number.isInteger(requestedWorkflow) && requestedWorkflow > 0) {
    const workflow = await getWorkflow(requestedWorkflow);
    return renderScoped(workflow, {
      projectId: null,
      projectCode: "",
      projectName: "",
      source: "missing",
      scope: "workflow",
    });
  }

  const workflows = await listWorkflows();
  return <WorkflowView initialWorkflows={workflows} />;
}

function renderScoped(workflow: WorkflowDTO | null, focus: WorkflowFocus) {
  return <WorkflowView initialWorkflows={workflow ? [workflow] : []} focus={focus} />;
}
