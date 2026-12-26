"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Edge } from "@xyflow/react";
import { decideProjectDelegation, runProjectDelegation } from "@/features/delegation/server/actions";
import { MANAGEMENT_STYLE_META } from "@/features/projects";;
import type { DelegationCockpitDTO } from "../application/cockpit-dto";
import type { ProjectDTO } from "@/features/projects";
import { EDGE_RUNTIME_STYLE, deriveEdgeRuntime, deriveNodeRuntime, type FlowNode, type Selection } from "./cockpit-flow";
import { buildStream, type StreamEvent } from "./cockpit-stream";

export interface DelegationCockpitProps {
  cockpit: DelegationCockpitDTO;
  project: ProjectDTO;
}

export type DelegationCockpitModel = ReturnType<typeof useDelegationCockpit>;

/**
 * DelegationCockpit state: selection/tabs, flow node/edge derivation,
 * the execution stream, and the approve/reject + play actions.
 * Extracted verbatim (slice 4ag); sections destructure this model.
 */
export function useDelegationCockpit({ cockpit, project }: DelegationCockpitProps) {
  const router = useRouter();
  const [selection, setSelection] = useState<Selection | null>(null);
  const [tab, setTab] = useState<"state" | "vfs" | "traces">("state");
  const [note, setNote] = useState("");
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [deciding, startDecision] = useTransition();
  const [playing, startPlaying] = useTransition();
  const [playError, setPlayError] = useState<string | null>(null);

  const { run, workflow, graph, checkpoints, tools, artifacts, traces, otelSpans, otelCostByPhase, state } = cockpit;
  const style = MANAGEMENT_STYLE_META[project.managementStyle];

  const nodeRuntime = useMemo(() => deriveNodeRuntime(graph.nodes, run), [graph.nodes, run]);
  const edgeRuntime = useMemo(() => deriveEdgeRuntime(graph.edges, nodeRuntime), [graph.edges, nodeRuntime]);

  const flowNodes: FlowNode[] = useMemo(
    () =>
      graph.nodes.map((node) => ({
        id: node.id,
        type: "cockpit",
        position: { x: node.position.x, y: node.position.y },
        data: {
          label: node.data.label,
          kind: node.data.kind,
          ...(node.data.detail ? { detail: node.data.detail } : {}),
          runtime: nodeRuntime.get(node.id) ?? "pending",
        },
      })),
    [graph.nodes, nodeRuntime],
  );

  const flowEdges: Edge[] = useMemo(
    () =>
      graph.edges.map((edge) => {
        const runtime = edgeRuntime.get(edge.id ?? `${edge.source}->${edge.target}`) ?? "pending";
        const edgeStyle = EDGE_RUNTIME_STYLE[runtime];
        return {
          id: edge.id ?? `${edge.source}->${edge.target}`,
          source: edge.source,
          target: edge.target,
          ...(edge.label ? { label: edge.label } : {}),
          animated: Boolean(edgeStyle.animated),
          style: {
            stroke: edgeStyle.stroke,
            strokeWidth: edgeStyle.strokeWidth,
            ...(edgeStyle.dashed ? { strokeDasharray: "6 4" } : {}),
          },
          labelStyle: { fontSize: 11, fill: "#3c4f46" },
          labelBgStyle: { fill: "#f1f6f3", stroke: "#dce6e0" },
          labelBgPadding: [4, 2] as [number, number],
          labelBgBorderRadius: 4,
        };
      }),
    [graph.edges, edgeRuntime],
  );

  const stream = useMemo(() => buildStream(cockpit), [cockpit]);

  const inspectNode = (node: FlowNode) => {
    const step = run?.steps.find((entry) => entry.key === node.id);
    setSelection({
      label: `Node · ${node.data.label}`,
      payload: {
        node: { id: node.id, kind: node.data.kind, label: node.data.label, detail: node.data.detail ?? null },
        runtime: nodeRuntime.get(node.id) ?? "pending",
        step: step ?? null,
        threadId: run?.threadId ?? null,
        runStatus: run?.status ?? "no_run",
      },
    });
  };

  const inspectEvent = (event: StreamEvent) => {
    setSelection({ label: `${event.kind} · ${event.title}`, payload: event.payload });
  };

  const decide = (decision: "approved" | "rejected") => {
    if (!run) return;
    const verb = decision === "approved" ? "Approve" : "Reject";
    if (!window.confirm(`${verb} the kickoff document for ${project.code}? The decision is recorded in the audit trail.`)) return;
    setDecisionError(null);
    startDecision(async () => {
      const result = await decideProjectDelegation({ runId: run.runId, decision, note: note.trim() || undefined });
      if (!result.ok) {
        setDecisionError(result.error);
        return;
      }
      setNote("");
      router.refresh();
    });
  };

  /** Play/Continue: the project's CTO and lead bot work through the run's steps now. */
  const playRun = () => {
    if (!run) return;
    setPlayError(null);
    startPlaying(async () => {
      const result = await runProjectDelegation({ runId: run.runId });
      if (!result.ok) setPlayError(result.error);
      router.refresh();
    });
  };

  const doneSteps = run?.steps.length ?? 0;
  const paused = run?.status === "awaiting_approval";

  return {
    artifacts, checkpoints, cockpit, decide, deciding, decisionError, doneSteps, edgeRuntime,
    flowEdges, flowNodes, graph, inspectEvent, inspectNode, nodeRuntime, note, otelCostByPhase,
    otelSpans, paused, playError, playRun, playing, project, router, run, selection, setNote,
    setSelection, setTab, setPlayError, setDecisionError, startDecision, startPlaying, state,
    stream, style, tab, tools, traces, workflow,
  };
}
