import "server-only";
import { defineTool } from "@/ai/tools/define-tool";
import { rimoraWorkflowsListInput, projectRimoraWorkflowsWire } from "@/ai/tools/adapters/rimora/workflows-input";
import { eraseRegisteredTool, type RegisteredTool, type RegisteredToolEntry, type ToolExecutionContext } from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";
import { withAuthorization } from "./authorization";

/**
 * Workflow-library read for chat agents.
 *
 * Kept in its own owner module and appended at the end of the composed registry
 * (`src/ai/tools/registry.ts`): the registry's existing order is a frozen contract
 * pinned positionally by the tool-contract tests, so new tools append at the tail
 * instead of shifting established groups.
 */
/**
 * Delegation owns the workflow catalogue read, bound by the orchestrator
 * into the execution context (WP3 slice 3m) — this adapter must not import
 * feature infrastructure. Fail closed when unbound.
 */
function delegationServices(context: ToolExecutionContext) {
  const services = context.services?.delegations;
  if (!services) {
    throw new ToolExecutionError("internal", "Delegation workflow operations are unavailable in this execution context.");
  }
  return services;
}

const rimoraWorkflowsList: RegisteredTool<Record<string, never>, Array<{
  id: number;
  slug: string | null;
  name: string;
  description: string;
  category: string;
  isTemplate: boolean;
  nodeCount: number;
  nodeKinds: string[];
  execution: string;
}>> = defineTool({
  name: "rimora.workflows.list",
  version: 1,
  description:
    "List the workflow definitions in the RIMORA workflow library — seeded templates plus any user-saved workflows — with name, slug, description, node count and whether an executable runtime profile exists. Call this whenever the user asks which workflow templates exist, whether a named workflow (such as UNIFIED DELEGATION GRAPH) exists, or which template to choose when creating a project; answer from this list after calling it, never from memory or documentation alone.",
  capability: "rimora",
  risk: "read",
  approval: "never",
  timeoutMs: 8_000,
  maxResultBytes: 50_000,
  input: rimoraWorkflowsListInput,
  projectWireSchema: projectRimoraWorkflowsWire,
  async execute(_args, context) {
    return await delegationServices(context).listWorkflows();
  },
});

export const RIMORA_WORKFLOW_TOOLS: readonly RegisteredToolEntry[] = [
  eraseRegisteredTool(withAuthorization(rimoraWorkflowsList)),
];
