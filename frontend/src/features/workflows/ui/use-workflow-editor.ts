"use client";

import { useState, useEffect, useMemo, useCallback, useTransition } from "react";
import { MarkerType, addEdge, type Connection, type Edge, useEdgesState, useNodesState } from "@xyflow/react";
import { serializeGraph, toFlowEdges, toFlowNodes, type FlowNode } from "./workflow-nodes";
import { normalizeWorkflowGraph, workflowFileName, type WorkflowDTO, type WorkflowNodeData } from "../domain/workflow-format";
import { saveWorkflowDefinition } from "@/features/workflows/server/actions";

export type WorkflowEditorModel = ReturnType<typeof useWorkflowEditor>;

/**
 * WorkflowEditor state: React Flow node/edge state, selection, dirty
 * tracking, and the save/export/import handlers. Extracted verbatim
 * (slice 4aj); the JSX lives in WorkflowEditorView.
 */
export function useWorkflowEditor({ workflow, onSaved }: {
  workflow: WorkflowDTO;
  onSaved: (saved: WorkflowDTO) => void;
}) {
  const [name, setName] = useState(workflow.name);
  const [description, setDescription] = useState(workflow.description);
  const [category, setCategory] = useState(workflow.category);
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>(toFlowNodes(workflow.graph));
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(toFlowEdges(workflow.graph));
  const [selection, setSelection] = useState<{ kind: "node" | "edge"; id: string } | null>(null);
  const [baseline, setBaseline] = useState(() =>
    JSON.stringify({ name: workflow.name, description: workflow.description, category: workflow.category, graph: workflow.graph }),
  );
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  const graph = useMemo(() => serializeGraph(nodes, edges), [nodes, edges]);
  const snapshot = JSON.stringify({ name, description, category, graph });
  const dirty = snapshot !== baseline;
  const selectedNodeId = selection?.kind === "node" ? selection.id : null;
  const selectedEdgeId = selection?.kind === "edge" ? selection.id : null;
  const selectedNode = selectedNodeId ? nodes.find((node) => node.id === selectedNodeId) : undefined;
  const selectedEdge = selectedEdgeId ? edges.find((edge) => edge.id === selectedEdgeId) : undefined;
  const selectedEdgeSource = selectedEdge ? nodes.find((node) => node.id === selectedEdge.source) : undefined;
  const selectedEdgeTarget = selectedEdge ? nodes.find((node) => node.id === selectedEdge.target) : undefined;

  useEffect(() => {
    const ids = new Set(nodes.map((node) => node.id));
    setEdges((current) => {
      const next = current.filter((edge) => ids.has(edge.source) && ids.has(edge.target));
      return next.length === current.length ? current : next;
    });
  }, [nodes, setEdges]);

  const onConnect = useCallback((connection: Connection) => {
    if (connection.source === connection.target) return;
    setEdges((current) =>
      addEdge(
        {
          ...connection,
          id: `e-${crypto.randomUUID().slice(0, 8)}`,
          type: "smoothstep",
          markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16, color: "#5a6c63" },
        },
        current,
      ),
    );
  }, [setEdges]);

  const onReconnect = useCallback((oldEdge: Edge, connection: Connection) => {
    if (connection.source === connection.target) return;
    setEdges((current) =>
      current.map((currentEdge) =>
        currentEdge.id === oldEdge.id
          ? {
              ...currentEdge,
              source: connection.source,
              target: connection.target,
              sourceHandle: connection.sourceHandle ?? undefined,
              targetHandle: connection.targetHandle ?? undefined,
            }
          : currentEdge,
      ),
    );
  }, [setEdges]);

  const addNode = () => {
    const id = `n-${crypto.randomUUID().slice(0, 8)}`;
    const index = nodes.length;
    setNodes((current) => [
      ...current,
      {
        id,
        type: "workflow",
        position: { x: 80 + (index % 4) * 230, y: 80 + Math.floor(index / 4) * 150 },
        data: { label: "New step", kind: "agent" },
      },
    ]);
    setSelection({ kind: "node", id });
    setMessage(null);
    setError(null);
  };

  const patchSelectedNode = (patch: Partial<WorkflowNodeData>) => {
    if (!selectedNodeId) return;
    setNodes((current) =>
      current.map((node) =>
        node.id === selectedNodeId
          ? { ...node, data: { ...node.data, ...patch, label: (patch.label ?? node.data.label).slice(0, 120), detail: (patch.detail ?? node.data.detail ?? "").slice(0, 600) } }
          : node,
      ),
    );
    setMessage(null);
  };

  const deleteSelectedNode = () => {
    if (!selectedNodeId) return;
    setNodes((current) => current.filter((node) => node.id !== selectedNodeId));
    setEdges((current) => current.filter((edge) => edge.source !== selectedNodeId && edge.target !== selectedNodeId));
    setSelection(null);
  };

  const patchSelectedEdgeLabel = (label: string) => {
    if (!selectedEdgeId) return;
    setEdges((current) => current.map((edge) => (edge.id === selectedEdgeId ? { ...edge, label: label.slice(0, 90) } : edge)));
    setMessage(null);
  };

  const deleteSelectedEdge = () => {
    if (!selectedEdgeId) return;
    setEdges((current) => current.filter((edge) => edge.id !== selectedEdgeId));
    setSelection(null);
  };

  const save = () => {
    const validated = normalizeWorkflowGraph(graph);
    if (!validated.ok) {
      setError(validated.error);
      return;
    }
    setError(null);
    setMessage(null);
    startSaving(async () => {
      const result = await saveWorkflowDefinition({
        id: workflow.id > 0 ? workflow.id : null,
        name,
        description,
        category,
        graph: validated.graph,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setName(result.data.name);
      setDescription(result.data.description);
      setCategory(result.data.category);
      setBaseline(
        JSON.stringify({
          name: result.data.name,
          description: result.data.description,
          category: result.data.category,
          graph: result.data.graph,
        }),
      );
      setMessage("Saved to the workspace database.");
      onSaved(result.data);
    });
  };

  const exportJson = () => {
    const payload = { version: 1, name, description, category, graph };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = workflowFileName(name);
    anchor.click();
    URL.revokeObjectURL(url);
    setMessage("Exported the workflow as JSON.");
  };

  return {
    workflow, name, setName, description, setDescription, category, setCategory, nodes, setNodes,
    onNodesChange, edges, setEdges, onEdgesChange, selection, setSelection, baseline,
    setBaseline, message, setMessage, error, setError, saving, startSaving, graph, snapshot,
    dirty, selectedNodeId, selectedEdgeId, selectedNode, selectedEdge, selectedEdgeSource,
    selectedEdgeTarget, onConnect, onReconnect, addNode, patchSelectedNode, deleteSelectedNode,
    patchSelectedEdgeLabel, deleteSelectedEdge, save, exportJson,
  };
}
