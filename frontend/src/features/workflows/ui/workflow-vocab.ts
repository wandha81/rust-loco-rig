/**
 * Client-safe workflow-format vocabulary re-exported from the workflows domain.
 * The canonical definitions live in `../domain/workflow-format` (only zod);
 * this leaf exists so other features' client components can read node-kind
 * metadata without importing the workflows barrel's server surface.
 */
export {
  WORKFLOW_NODE_KINDS,
  WORKFLOW_MAX_NODES,
  WORKFLOW_MAX_EDGES,
  WORKFLOW_NAME_MAX,
  WORKFLOW_DESCRIPTION_MAX,
  WORKFLOW_CATEGORY_MAX,
  WORKFLOW_NODE_KIND_META,
  normalizeWorkflowGraph,
  normalizeWorkflowImport,
  emptyWorkflowGraph,
  normalizeWorkflowText,
  workflowFileName,
} from "../domain/workflow-format";

export type {
  WorkflowNodeKind,
  WorkflowNodeData,
  WorkflowNode,
  WorkflowEdge,
  WorkflowGraph,
  WorkflowDTO,
  WorkflowImportPayload,
} from "../domain/workflow-format";
