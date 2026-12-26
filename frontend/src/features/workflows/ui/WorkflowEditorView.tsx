"use client";

import "@xyflow/react/dist/style.css";
import { Background, BackgroundVariant, Controls, MiniMap, Panel, ReactFlow, type Edge } from "@xyflow/react";
import { ArrowDownToLine, GitBranch, Loader2, Plus, Save, Trash2 } from "lucide-react";
import { DEFAULT_EDGE_STYLE, NODE_TYPES } from "./workflow-nodes";
import { WORKFLOW_CATEGORY_MAX, WORKFLOW_DESCRIPTION_MAX, WORKFLOW_NAME_MAX, WORKFLOW_NODE_KINDS, WORKFLOW_NODE_KIND_META, type WorkflowNodeData } from "../domain/workflow-format";
import type { WorkflowEditorModel } from "./use-workflow-editor";

/**
 * The workflow editor canvas and inspector, destructuring the editor
 * hook model so the body stays byte-identical (slice 4aj).
 */
export function WorkflowEditorView({ panel }: { panel: WorkflowEditorModel }) {
  const { workflow, name, setName, description, setDescription, category, setCategory, nodes, onNodesChange, edges, onEdgesChange, setSelection, message, setMessage, error, saving, dirty, selectedNode, selectedEdge, selectedEdgeSource, selectedEdgeTarget, onConnect, onReconnect, addNode, patchSelectedNode, deleteSelectedNode, patchSelectedEdgeLabel, deleteSelectedEdge, save, exportJson } = panel;
  return (
  <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_19rem]">
    <div className="min-w-0 space-y-3">
      <section className="card p-3 sm:p-4" aria-label="Workflow details">
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="block sm:col-span-2">
            <span className="label">Name</span>
            <input
              className="field"
              value={name}
              maxLength={WORKFLOW_NAME_MAX}
              onChange={(event) => {
                setName(event.target.value);
                setMessage(null);
              }}
            />
          </label>
          <label className="block">
            <span className="label">Category</span>
            <input
              className="field"
              value={category}
              maxLength={WORKFLOW_CATEGORY_MAX}
              onChange={(event) => {
                setCategory(event.target.value);
                setMessage(null);
              }}
              placeholder="LangChain, SDLC, Custom…"
            />
          </label>
          <label className="block">
            <span className="label">Description</span>
            <input
              className="field"
              value={description}
              maxLength={WORKFLOW_DESCRIPTION_MAX}
              onChange={(event) => {
                setDescription(event.target.value);
                setMessage(null);
              }}
              placeholder="What this workflow documents"
            />
          </label>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-primary btn-sm" onClick={save} disabled={saving || !dirty}>
            {saving ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Save size={15} aria-hidden="true" />}
            {saving ? "Saving…" : dirty ? "Save to database" : "Saved"}
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={addNode}>
            <Plus size={15} aria-hidden="true" />
            Add node
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={exportJson}>
            <ArrowDownToLine size={15} aria-hidden="true" />
            Export JSON
          </button>
          <span className="ml-auto text-[11px] text-ink-3" aria-live="polite">
            {dirty ? "Unsaved changes" : "All changes saved"}
          </span>
        </div>

        {message && <p className="mt-2 rounded-xl bg-mint-50 px-3 py-2 text-[12px] text-mint-800" role="status">{message}</p>}
        {error && <p className="mt-2 rounded-xl bg-clay-50 px-3 py-2 text-[12px] font-medium text-clay-800" role="alert">{error}</p>}
      </section>

      <div className="card overflow-hidden">
        <div className="h-[560px] min-h-[420px] w-full sm:h-[640px]">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={(_event, node) => setSelection({ kind: "node", id: node.id })}
            onEdgeClick={(_event, edge) => setSelection({ kind: "edge", id: edge.id })}
            onPaneClick={() => setSelection(null)}
            onReconnect={onReconnect}
            defaultEdgeOptions={DEFAULT_EDGE_STYLE}
            fitView
            minZoom={0.15}
            maxZoom={1.8}
            deleteKeyCode={["Backspace", "Delete"]}
            proOptions={{ hideAttribution: false }}
          >
            <Background variant={BackgroundVariant.Dots} gap={18} size={1} color="#c3d2ca" />
            <Controls showInteractive={false} />
            <MiniMap
              pannable
              zoomable
              nodeColor={(node) => {
                const data = node.data as WorkflowNodeData;
                return WORKFLOW_NODE_KIND_META[data.kind]?.border ?? "#5a6c63";
              }}
              maskColor="rgba(241, 246, 243, 0.65)"
            />
            <Panel position="top-left" className="rounded-lg border border-line bg-surface/95 px-2 py-1 text-[10px] font-semibold text-ink-2">
              {nodes.length} nodes · {edges.length} edges
            </Panel>
          </ReactFlow>
        </div>
      </div>
    </div>

    <aside className="space-y-3">
      <section className="card p-3 sm:p-4" aria-label="Graph inspector">
        <h3 className="flex items-center gap-1.5 font-display text-[14px] font-bold">
          <GitBranch size={14} className="text-mint-700" aria-hidden="true" />
          Inspector
        </h3>
        {selectedNode ? (
          <div className="mt-2 space-y-2">
            <label className="block">
              <span className="label">Label</span>
              <input
                className="field"
                value={selectedNode.data.label}
                maxLength={120}
                onChange={(event) => patchSelectedNode({ label: event.target.value })}
              />
            </label>
            <label className="block">
              <span className="label">Kind</span>
              <select
                className="field"
                value={selectedNode.data.kind}
                onChange={(event) => patchSelectedNode({ kind: event.target.value as WorkflowNodeData["kind"] })}
              >
                {WORKFLOW_NODE_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {WORKFLOW_NODE_KIND_META[kind].label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="label">Detail</span>
              <textarea
                className="field min-h-24 resize-y text-[12px]"
                value={selectedNode.data.detail ?? ""}
                maxLength={600}
                onChange={(event) => patchSelectedNode({ detail: event.target.value })}
                placeholder="What happens at this step"
              />
            </label>
            <button type="button" className="btn btn-outline btn-sm text-clay-800" onClick={deleteSelectedNode}>
              <Trash2 size={14} aria-hidden="true" />
              Delete node
            </button>
          </div>
        ) : selectedEdge ? (
          <div className="mt-2 space-y-2">
            <p className="text-[12px] leading-relaxed text-ink-2">
              <strong className="text-ink">{selectedEdgeSource?.data.label ?? selectedEdge.source}</strong>
              {" → "}
              <strong className="text-ink">{selectedEdgeTarget?.data.label ?? selectedEdge.target}</strong>
            </p>
            <label className="block">
              <span className="label">Edge label</span>
              <input
                className="field"
                value={typeof selectedEdge.label === "string" ? selectedEdge.label : ""}
                maxLength={90}
                placeholder="e.g. REVISE"
                onChange={(event) => patchSelectedEdgeLabel(event.target.value)}
              />
            </label>
            <p className="text-[11px] leading-relaxed text-ink-3">
              Drag either endpoint onto another node to reconnect it — side handles keep loop-backs beside the
              chain instead of crossing it. Backspace also deletes the selected edge.
            </p>
            <button type="button" className="btn btn-outline btn-sm text-clay-800" onClick={deleteSelectedEdge}>
              <Trash2 size={14} aria-hidden="true" />
              Delete edge
            </button>
          </div>
        ) : (
          <p className="mt-2 text-[12px] leading-relaxed text-ink-2">
            Select a node to edit its label, kind and detail, or select an edge to relabel, reconnect or delete
            it. Drag from a node&apos;s handle (bottom or side) to another node&apos;s handle to connect them —
            side handles keep loop-backs beside the chain instead of crossing it. Dragging a node moves it, and{" "}
            <strong className="font-semibold text-ink">Save</strong> persists the new position.
          </p>
        )}
      </section>

      <section className="card p-3 sm:p-4" aria-label="Graph legend">
        <h3 className="font-display text-[14px] font-bold">Legend</h3>
        <ul className="mt-2 grid grid-cols-2 gap-1.5">
          {WORKFLOW_NODE_KINDS.map((kind) => {
            const meta = WORKFLOW_NODE_KIND_META[kind];
            return (
              <li key={kind} className="flex items-center gap-1.5 text-[11px] text-ink-2">
                <span
                  className="size-2.5 shrink-0 rounded-sm border"
                  style={{ background: meta.background, borderColor: meta.border }}
                  aria-hidden="true"
                />
                {meta.label}
              </li>
            );
          })}
        </ul>
        <p className="mt-2 text-[11px] leading-relaxed text-ink-3">
          {workflow.isTemplate ? "Seeded template" : "Saved diagram"}
          {workflow.id > 0 ? ` · record #${workflow.id}` : " · not saved yet"}
        </p>
      </section>
    </aside>
  </div>
  );
}
