"use client";

import { Background, BackgroundVariant, Controls, MiniMap, Panel, ReactFlow } from "@xyflow/react";
import { NODE_TYPES, type FlowNode } from "./cockpit-flow";
import type { DelegationCockpitModel } from "./use-delegation-cockpit";

export function CockpitGraphPanel({ panel }: { panel: DelegationCockpitModel }) {
  const { flowEdges, flowNodes, inspectNode } = panel;
  return (
    <>
      {/* Left panel — interactive graph topology */}
      <div className="card min-w-0 overflow-hidden p-0">
        <div className="flex items-center justify-between border-b border-line px-3 py-2">
          <p className="text-[11px] font-semibold text-ink-2">LangGraph HITL workflow topology</p>
          <span className="font-mono text-[9px] text-ink-3">{flowNodes.length} nodes</span>
        </div>
        <p className="px-3 pt-2 text-[10px] leading-relaxed text-ink-3">
          Click any node to inspect its state in the inspector. Pulsing orange badges mark an
          <code className="mx-1 rounded bg-paper px-1 font-mono">interrupt()</code>
          pause waiting for a human.
        </p>
        <div className="h-[420px] min-h-[320px] w-full sm:h-[520px]">
          <ReactFlow
            nodes={flowNodes}
            edges={flowEdges}
            nodeTypes={NODE_TYPES}
            nodesDraggable={false}
            nodesConnectable={false}
            edgesFocusable={false}
            onNodeClick={(_event, node) => inspectNode(node as FlowNode)}
            fitView
            fitViewOptions={{ padding: 0.2 }}
            minZoom={0.2}
            maxZoom={1.6}
            proOptions={{ hideAttribution: false }}
          >
            <Background variant={BackgroundVariant.Dots} gap={18} size={1} color="#c3d2ca" />
            <Controls showInteractive={false} />
            <MiniMap pannable zoomable nodeColor={() => "#5a6c63"} maskColor="rgba(241, 246, 243, 0.65)" />
            <Panel position="bottom-left" className="rounded-lg border border-line bg-surface/95 px-2 py-1 text-[9px] text-ink-2">
              <span className="mr-2 inline-flex items-center gap-1"><span className="size-2 rounded-full bg-[#2bb583]" /> done</span>
              <span className="mr-2 inline-flex items-center gap-1"><span className="size-2 rounded-full bg-[#d9604c]" /> HITL</span>
              <span className="mr-2 inline-flex items-center gap-1"><span className="size-2 rounded-full bg-[#e2a03a]" /> live</span>
              <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-[#b7c3bd]" /> skipped</span>
            </Panel>
          </ReactFlow>
        </div>
      </div>
    </>
  );
}
