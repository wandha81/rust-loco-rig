/**
 * React Flow adapters for the workflow canvas: the node card (with side handles for
 * loop-back edges), node/edge converters, and the graph serializer. Kept out of
 * WorkflowView so the editor component stays under the file-size budget.
 */
import { Handle, MarkerType, Position, type Edge, type Node, type NodeProps } from "@xyflow/react";
import { WORKFLOW_NODE_KIND_META, type WorkflowGraph, type WorkflowNodeData } from "../domain/workflow-format";

export type FlowNode = Node<WorkflowNodeData, "workflow">;

export const NODE_TYPES = { workflow: WorkflowNodeCard };

export const DEFAULT_EDGE_STYLE = {
  type: "smoothstep",
  markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16, color: "#5a6c63" },
  style: { stroke: "#5a6c63", strokeWidth: 1.5 },
  labelStyle: { fontSize: 11, fill: "#3c4f46" },
  labelBgStyle: { fill: "#f1f6f3", stroke: "#dce6e0" },
  labelBgPadding: [4, 2] as [number, number],
  labelBgBorderRadius: 4,
};

function WorkflowNodeCard({ data, selected }: NodeProps<FlowNode>) {
  const meta = WORKFLOW_NODE_KIND_META[data.kind] ?? WORKFLOW_NODE_KIND_META.agent;
  const handleStyle = { width: 8, height: 8, background: meta.border, border: "2px solid #ffffff" };
  return (
    <div
      className="rounded-xl border-2 px-3 py-2 shadow-card"
      style={{
        borderColor: selected ? "#0f1f1a" : meta.border,
        background: meta.background,
        color: meta.text,
        minWidth: 168,
        maxWidth: 248,
      }}
    >
      <Handle type="target" position={Position.Top} style={handleStyle} />
      <Handle id="target-left" type="target" position={Position.Left} style={handleStyle} />
      <Handle id="target-right" type="target" position={Position.Right} style={handleStyle} />
      <p className="font-mono text-[9px] font-semibold tracking-wide uppercase opacity-70">{meta.label}</p>
      <p className="mt-0.5 text-[12px] leading-snug font-semibold">{data.label}</p>
      {data.detail ? <p className="mt-1 text-[10px] leading-snug opacity-80">{data.detail}</p> : null}
      <Handle type="source" position={Position.Bottom} style={handleStyle} />
      <Handle id="source-left" type="source" position={Position.Left} style={handleStyle} />
      <Handle id="source-right" type="source" position={Position.Right} style={handleStyle} />
    </div>
  );
}

export function toFlowNodes(graph: WorkflowGraph): FlowNode[] {
  return graph.nodes.map((node) => ({
    id: node.id,
    type: "workflow",
    position: { x: node.position.x, y: node.position.y },
    data: {
      label: node.data.label,
      kind: node.data.kind,
      ...(node.data.detail ? { detail: node.data.detail } : {}),
    },
  }));
}

export function toFlowEdges(graph: WorkflowGraph): Edge[] {
  const yById = new Map(graph.nodes.map((node) => [node.id, node.position.y]));
  return graph.edges.map((edge) => {
    // Loop-backs (target above source) route around the right side instead of crossing the chain.
    const upward = (yById.get(edge.target) ?? 0) < (yById.get(edge.source) ?? 0);
    const sourceHandle = edge.sourceHandle ?? (upward ? "source-right" : undefined);
    const targetHandle = edge.targetHandle ?? (upward ? "target-right" : undefined);
    return {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      ...(edge.label ? { label: edge.label } : {}),
      ...(edge.animated ? { animated: true } : {}),
      ...(sourceHandle ? { sourceHandle } : {}),
      ...(targetHandle ? { targetHandle } : {}),
      type: "smoothstep",
    };
  });
}

/** Strips React Flow's runtime fields so only the persisted document is saved. */
export function serializeGraph(nodes: FlowNode[], edges: Edge[]): WorkflowGraph {
  return {
    nodes: nodes.map((node) => ({
      id: node.id,
      type: "workflow",
      position: { x: Math.round(node.position.x), y: Math.round(node.position.y) },
      data: {
        label: node.data.label.slice(0, 120),
        kind: node.data.kind,
        ...(node.data.detail ? { detail: node.data.detail.slice(0, 600) } : {}),
      },
    })),
    edges: edges.map((edge) => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      ...(typeof edge.label === "string" && edge.label.trim() ? { label: edge.label.slice(0, 90) } : {}),
      ...(edge.animated ? { animated: true } : {}),
      ...(typeof edge.sourceHandle === "string" && edge.sourceHandle ? { sourceHandle: edge.sourceHandle.slice(0, 40) } : {}),
      ...(typeof edge.targetHandle === "string" && edge.targetHandle ? { targetHandle: edge.targetHandle.slice(0, 40) } : {}),
      type: "smoothstep",
    })),
  };
}
