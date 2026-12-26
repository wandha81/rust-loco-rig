"use client";

import { Handle, Position, type Node, type NodeProps, type NodeTypes } from "@xyflow/react";
import { WORKFLOW_NODE_KIND_META, type WorkflowNodeData } from "@/features/workflows/ui/workflow-vocab";
import { Check, Clock, Minus, X } from "lucide-react";
import { Chip, type Tone } from "@/components/ui";
import type { DelegationNodeRuntime, ProjectDelegationRunStatus } from "../domain/delegation-dto";
import type { DelegationCockpitDTO } from "../application/cockpit-dto";

/**
 * Flow-graph leaves for the delegation cockpit: node/edge runtime
 * derivations, styles, and the cockpit node renderer. Extracted
 * verbatim from DelegationCockpit (slice 4ag).
 */
export type FlowNodeData = WorkflowNodeData & { runtime: DelegationNodeRuntime };
export type FlowNode = Node<FlowNodeData, "cockpit">;

export interface Selection {
  label: string;
  payload: Record<string, unknown>;
}

export const RUN_STATUS_META: Record<ProjectDelegationRunStatus, { label: string; tone: Tone; dot: boolean }> = {
  queued: { label: "Queued", tone: "neutral", dot: false },
  running: { label: "Running", tone: "plum", dot: true },
  awaiting_approval: { label: "Paused at HITL Gate", tone: "sun", dot: true },
  approved: { label: "Approved", tone: "mint", dot: false },
  rejected: { label: "Rejected", tone: "clay", dot: false },
  failed: { label: "Failed", tone: "clay", dot: false },
  expired: { label: "Expired", tone: "neutral", dot: false },
};

export const NODE_RUNTIME_STYLE: Record<DelegationNodeRuntime, { ring: string; badge: string | null; dim: boolean }> = {
  done: { ring: "#2bb583", badge: "✓", dim: false },
  active: { ring: "#e2a03a", badge: "•", dim: false },
  paused: { ring: "#d9604c", badge: "interrupt()", dim: false },
  pending: { ring: "#c3d2ca", badge: null, dim: false },
  skipped: { ring: "#b7c3bd", badge: "skipped", dim: true },
};

export type EdgeRuntime = "traversed" | "live" | "skipped" | "pending";

export const EDGE_RUNTIME_STYLE: Record<EdgeRuntime, { stroke: string; strokeWidth: number; animated?: boolean; dashed?: boolean }> = {
  traversed: { stroke: "#2bb583", strokeWidth: 2 },
  live: { stroke: "#e2a03a", strokeWidth: 2.5, animated: true },
  skipped: { stroke: "#b7c3bd", strokeWidth: 1.5, dashed: true },
  pending: { stroke: "#c3d2ca", strokeWidth: 1.5 },
};

export function CockpitNode({ data, selected }: NodeProps<FlowNode>) {
  const meta = WORKFLOW_NODE_KIND_META[data.kind] ?? WORKFLOW_NODE_KIND_META.agent;
  const runtime = NODE_RUNTIME_STYLE[data.runtime] ?? NODE_RUNTIME_STYLE.pending;
  return (
    <div
      className="rounded-xl border-2 px-3 py-2 shadow-card transition-opacity"
      style={{
        borderColor: runtime.ring,
        background: meta.background,
        color: meta.text,
        minWidth: 168,
        maxWidth: 248,
        opacity: runtime.dim ? 0.55 : 1,
        borderStyle: data.runtime === "skipped" ? "dashed" : "solid",
        outline: selected ? `2px solid #0f1f1a` : undefined,
      }}
    >
      <Handle
        type="target"
        position={Position.Top}
        style={{ width: 8, height: 8, background: runtime.ring, border: "2px solid #ffffff" }}
      />
      <div className="flex items-start justify-between gap-1.5">
        <p className="font-mono text-[9px] font-semibold tracking-wide uppercase opacity-70">{meta.label}</p>
        {runtime.badge && (
          <span
            className={`shrink-0 rounded-full px-1.5 py-0.5 text-[8px] font-bold ${
              data.runtime === "paused"
                ? "animate-pulse bg-[#d9604c] text-white"
                : data.runtime === "done"
                  ? "bg-[#2bb583] text-white"
                  : data.runtime === "skipped"
                    ? "bg-[#b7c3bd] text-white"
                    : "bg-[#e2a03a] text-white"
            }`}
          >
            {runtime.badge}
          </span>
        )}
      </div>
      <p className="mt-0.5 text-[12px] leading-snug font-semibold">{data.label}</p>
      {data.detail ? <p className="mt-1 text-[10px] leading-snug opacity-80">{data.detail}</p> : null}
      <Handle
        type="source"
        position={Position.Bottom}
        style={{ width: 8, height: 8, background: runtime.ring, border: "2px solid #ffffff" }}
      />
    </div>
  );
}

export const NODE_TYPES: NodeTypes = { cockpit: CockpitNode };

/** Derives per-node runtime state from the run's recorded steps and status. */
export function deriveNodeRuntime(
  nodes: DelegationCockpitDTO["graph"]["nodes"],
  run: DelegationCockpitDTO["run"],
): Map<string, DelegationNodeRuntime> {
  const state = new Map<string, DelegationNodeRuntime>();
  const byPosition = [...nodes].sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
  const startId = byPosition.find((node) => node.data.kind === "start")?.id;
  const endId = byPosition.find((node) => node.data.kind === "end")?.id;
  const humanId = byPosition.find((node) => node.data.kind === "human")?.id;
  const stepIds = new Set(run?.steps.map((step) => step.key) ?? []);
  const decided = run?.status === "approved" || run?.status === "rejected";

  for (const node of nodes) {
    let runtime: DelegationNodeRuntime = "pending";
    if (stepIds.has(node.id)) runtime = "done";
    if (node.id === startId) runtime = run ? "done" : "active";
    if (node.id === humanId) {
      if (decided) runtime = "done";
      else if (run && (run.status === "awaiting_approval" || run.status === "expired")) runtime = "paused";
      else if (run) runtime = "pending";
    }
    if (node.id === endId && decided) runtime = "done";
    if (decided && runtime === "pending" && node.id !== endId) runtime = "skipped";
    if (run?.status === "failed" && runtime === "pending" && node.id !== humanId && node.id !== endId) {
      runtime = "skipped";
    }
    state.set(node.id, runtime);
  }
  return state;
}

export function deriveEdgeRuntime(
  edges: DelegationCockpitDTO["graph"]["edges"],
  nodeState: Map<string, DelegationNodeRuntime>,
): Map<string, EdgeRuntime> {
  const state = new Map<string, EdgeRuntime>();
  for (const edge of edges) {
    const from = nodeState.get(edge.source) ?? "pending";
    const to = nodeState.get(edge.target) ?? "pending";
    let runtime: EdgeRuntime = "pending";
    if (from === "done" && to === "done") runtime = "traversed";
    else if (from === "done" && (to === "paused" || to === "active")) runtime = "live";
    else if (from === "skipped" || to === "skipped" || (from === "done" && to === "pending")) runtime = "skipped";
    state.set(edge.id ?? `${edge.source}->${edge.target}`, runtime);
  }
  return state;
}
