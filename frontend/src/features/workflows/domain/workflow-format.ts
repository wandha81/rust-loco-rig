import { z } from "zod";

/**
 * Shared, client-safe format for the `/workflow` diagrams.
 *
 * The graph is a plain document — nodes with saved canvas positions and labelled edges —
 * so the exact same object can be rendered by React Flow, stored as JSON in SQLite, and
 * exported or imported as a file. Nothing here executes a workflow; it only describes one.
 */

export const WORKFLOW_NODE_KINDS = [
  "start",
  "agent",
  "tool",
  "decision",
  "human",
  "data",
  "end",
] as const;

export type WorkflowNodeKind = (typeof WORKFLOW_NODE_KINDS)[number];

export type WorkflowNodeData = {
  label: string;
  kind: WorkflowNodeKind;
  detail?: string;
};

export type WorkflowNode = {
  id: string;
  type?: string;
  position: { x: number; y: number };
  data: WorkflowNodeData;
};

export type WorkflowEdge = {
  id: string;
  source: string;
  target: string;
  label?: string;
  animated?: boolean;
  type?: string;
  /** React Flow handle ids (e.g. "source-left"); absent binds the default top/bottom handles. */
  sourceHandle?: string;
  targetHandle?: string;
};

export type WorkflowGraph = {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
};

export type WorkflowDTO = {
  id: number;
  slug: string | null;
  name: string;
  description: string;
  category: string;
  graph: WorkflowGraph;
  isTemplate: boolean;
  createdAt: string;
  updatedAt: string;
};

export type WorkflowImportPayload = {
  name: string;
  description: string;
  category: string;
  graph: WorkflowGraph;
};

export const WORKFLOW_MAX_NODES = 200;
export const WORKFLOW_MAX_EDGES = 400;
export const WORKFLOW_NAME_MAX = 90;
export const WORKFLOW_DESCRIPTION_MAX = 1_200;
export const WORKFLOW_CATEGORY_MAX = 40;

export const WORKFLOW_NODE_KIND_META: Record<
  WorkflowNodeKind,
  { label: string; background: string; border: string; text: string }
> = {
  start: { label: "Start", background: "#e0ecfa", border: "#4c8fd9", text: "#1f4f85" },
  agent: { label: "Agent", background: "#d7f5e7", border: "#2bb583", text: "#0f5f44" },
  tool: { label: "Tool", background: "#ece6f8", border: "#8c6bc9", text: "#4d3486" },
  decision: { label: "Decision", background: "#fbefd6", border: "#e2a03a", text: "#7a4e08" },
  human: { label: "Human gate", background: "#fbe5df", border: "#d9604c", text: "#8f2f1f" },
  data: { label: "Record", background: "#f1f6f3", border: "#5a6c63", text: "#3c4f46" },
  end: { label: "End", background: "#e6e9e7", border: "#0f1f1a", text: "#0f1f1a" },
};

const NODE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;

const positionSchema = z.object({
  x: z.number().finite().min(-50_000).max(50_000),
  y: z.number().finite().min(-50_000).max(50_000),
});

const nodeSchema = z.object({
  id: z.string().trim().regex(NODE_ID_PATTERN, "Node ids may only use letters, numbers, - and _."),
  type: z.string().trim().max(40).optional(),
  position: positionSchema,
  data: z.object({
    label: z.string().trim().min(1, "Every node needs a label.").max(120),
    kind: z.enum(WORKFLOW_NODE_KINDS),
    detail: z.string().trim().max(600).optional(),
  }),
});

const edgeSchema = z.object({
  id: z.string().trim().max(120).optional(),
  source: z.string().trim().min(1),
  target: z.string().trim().min(1),
  label: z.string().trim().max(90).optional(),
  animated: z.boolean().optional(),
  type: z.string().trim().max(40).optional(),
  sourceHandle: z.string().trim().max(40).optional(),
  targetHandle: z.string().trim().max(40).optional(),
});

const graphSchema = z.object({
  nodes: z.array(nodeSchema).max(WORKFLOW_MAX_NODES),
  edges: z.array(edgeSchema).max(WORKFLOW_MAX_EDGES),
});

const importedFileSchema = z.object({
  name: z.string().trim().min(1).max(WORKFLOW_NAME_MAX).optional(),
  description: z.string().trim().max(WORKFLOW_DESCRIPTION_MAX).optional(),
  category: z.string().trim().max(WORKFLOW_CATEGORY_MAX).optional(),
  graph: graphSchema,
});

function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message || "The workflow file is not valid.";
}

function normalizeGraph(input: z.infer<typeof graphSchema>): { ok: true; graph: WorkflowGraph } | { ok: false; error: string } {
  const nodeIds = new Set<string>();
  const nodes: WorkflowNode[] = [];
  for (const node of input.nodes) {
    if (nodeIds.has(node.id)) return { ok: false, error: `Node id "${node.id}" is used more than once.` };
    nodeIds.add(node.id);
    nodes.push({
      id: node.id,
      ...(node.type ? { type: node.type } : {}),
      position: { x: node.position.x, y: node.position.y },
      data: {
        label: node.data.label,
        kind: node.data.kind,
        ...(node.data.detail ? { detail: node.data.detail } : {}),
      },
    });
  }

  const edgeIds = new Set<string>();
  const edges: WorkflowEdge[] = [];
  for (const [index, edge] of input.edges.entries()) {
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) {
      return { ok: false, error: `An edge points at a node that is not in the graph (edge ${index + 1}).` };
    }
    const baseId = edge.id || `${edge.source}->${edge.target}`;
    let id = baseId;
    let suffix = 2;
    while (edgeIds.has(id)) id = `${baseId}-${suffix++}`;
    edgeIds.add(id);
    edges.push({
      id,
      source: edge.source,
      target: edge.target,
      ...(edge.label ? { label: edge.label } : {}),
      ...(edge.animated ? { animated: true } : {}),
      ...(edge.type ? { type: edge.type } : {}),
      ...(edge.sourceHandle ? { sourceHandle: edge.sourceHandle } : {}),
      ...(edge.targetHandle ? { targetHandle: edge.targetHandle } : {}),
    });
  }

  return { ok: true, graph: { nodes, edges } };
}

/** Validates one graph document, returning a bounded, normalised copy. */
export function normalizeWorkflowGraph(value: unknown): { ok: true; graph: WorkflowGraph } | { ok: false; error: string } {
  const parsed = graphSchema.safeParse(value);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return normalizeGraph(parsed.data);
}

/** Accepts either an exported workflow file or a bare `{ nodes, edges }` graph. */
export function normalizeWorkflowImport(
  value: unknown,
): { ok: true; payload: WorkflowImportPayload } | { ok: false; error: string } {
  const wrapped = importedFileSchema.safeParse(value);
  if (wrapped.success) {
    const graph = normalizeGraph(wrapped.data.graph);
    if (!graph.ok) return graph;
    return {
      ok: true,
      payload: {
        name: wrapped.data.name ?? "Imported workflow",
        description: wrapped.data.description ?? "",
        category: wrapped.data.category ?? "Custom",
        graph: graph.graph,
      },
    };
  }

  const direct = graphSchema.safeParse(value);
  if (direct.success) {
    const graph = normalizeGraph(direct.data);
    if (!graph.ok) return graph;
    return {
      ok: true,
      payload: { name: "Imported workflow", description: "", category: "Custom", graph: graph.graph },
    };
  }

  return { ok: false, error: firstIssue(wrapped.error) };
}

export function emptyWorkflowGraph(): WorkflowGraph {
  return { nodes: [], edges: [] };
}

export function normalizeWorkflowText(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function workflowFileName(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${slug || "workflow"}.workflow.json`;
}
