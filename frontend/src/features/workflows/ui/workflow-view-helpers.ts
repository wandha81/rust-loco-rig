import {
  emptyWorkflowGraph, type WorkflowDTO,
} from "../domain/workflow-format";

/**
 * Shared leaves for the workflow view: the page-focus scope contract,
 * workflow ordering, and the blank draft factory. Extracted verbatim
 * (slice 4aj).
 */
/**
 * Scopes the page to a single workflow: the LangChain/DeepAgents delegation workflow
 * configured during a project's creation (`?project=…`) or one stored definition
 * (`?workflow=…`). The editor stays fully interactive; the library actions do not apply.
 */
export interface WorkflowFocus {
  projectId: number | null;
  projectCode: string;
  projectName: string;
  source: "delegation_run" | "project" | "default" | "missing";
  scope: "project" | "workflow";
}

export function sortWorkflows(items: WorkflowDTO[]): WorkflowDTO[] {
  return [...items].sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
}

export function makeDraftWorkflow(): WorkflowDTO {
  const now = new Date().toISOString();
  return {
    id: 0,
    slug: null,
    name: "Untitled workflow",
    description: "",
    category: "Custom",
    graph: emptyWorkflowGraph(),
    isTemplate: false,
    createdAt: now,
    updatedAt: now,
  };
}
