"use client";

import { MERMAID_VIEWER_PAN_STEP } from "./mermaid-viewer";
import { MermaidViewerControlPanel } from "@/features/visual-guide/ui/MermaidViewerControlPanel";
import type { MermaidDiagramModel } from "./use-mermaid-diagram";

/**
 * The rendered chart figure with its viewer controls, destructuring
 * the diagram hook model so the body stays byte-identical (slice 4au).
 */
export function MermaidDiagramView({ panel }: { panel: MermaidDiagramModel }) {
  const { svg, error, showSource, setShowSource, viewerState, dragging, viewportRef, figureRef, handlePan, handleZoomIn, handleZoomOut, handleReset, handlePointerDown, handlePointerMove, endDrag, handleKeyDown, chart, title, caption } = panel;
  return (
  <figure className="rounded-2xl border border-line bg-surface p-3 sm:p-4">
    <figcaption className="mb-2 flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0">
        <p className="text-[13px] font-semibold">{title}</p>
        {caption && <p className="mt-0.5 text-[11px] leading-relaxed text-ink-3">{caption}</p>}
      </div>
      <button
        type="button"
        className="btn btn-ghost btn-sm shrink-0"
        aria-expanded={showSource}
        onClick={() => setShowSource((value) => !value)}
      >
        {showSource ? "Hide source" : "Mermaid source"}
      </button>
    </figcaption>

    {svg ? (
      <>
        <MermaidViewerControlPanel
          state={viewerState}
          onPan={handlePan}
          onZoomIn={handleZoomIn}
          onZoomOut={handleZoomOut}
          onReset={handleReset}
          panStep={MERMAID_VIEWER_PAN_STEP}
        />
        <div
          ref={viewportRef}
          tabIndex={0}
          role="region"
          aria-label={`${title} diagram viewport`}
          onKeyDown={handleKeyDown}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          className={`relative flex h-[460px] touch-none items-center justify-center overflow-hidden rounded-xl border border-line bg-white p-4 select-none focus-visible:ring-2 focus-visible:ring-mint-600 focus-visible:outline-none sm:h-[560px] sm:p-6 ${
            dragging ? "cursor-grabbing" : "cursor-grab"
          }`}
        >
          <div
            ref={figureRef}
            className={`mermaid-figure flex h-full w-full items-center justify-center [&_svg]:block [&_svg]:h-full [&_svg]:w-full [&_svg]:max-h-full [&_svg]:max-w-full ${
              dragging ? "" : "transition-transform duration-75 ease-out"
            }`}
            style={{
              transform: `translate3d(${viewerState.panX}px, ${viewerState.panY}px, 0) scale(${viewerState.zoom})`,
              transformOrigin: "center center",
            }}
            // The chart is authored in this repository and rendered with securityLevel "strict".
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        </div>
      </>
    ) : error ? (
      <div className="rounded-xl border border-clay-500/40 bg-clay-50 p-3">
        <p className="text-[12px] font-semibold text-clay-800">This diagram could not be drawn in this browser.</p>
        <p className="mt-1 font-mono text-[11px] break-words text-clay-800/80">{error}</p>
        <p className="mt-1 text-[11px] text-ink-2">The Mermaid source below still describes the logic.</p>
      </div>
    ) : (
      <div className="grid h-40 place-items-center rounded-xl border border-dashed border-line-2 text-[12px] text-ink-3" role="status">
        Drawing the diagram…
      </div>
    )}

    {showSource && (
      <pre className="mt-2 max-h-72 overflow-auto rounded-xl bg-ink p-3 font-mono text-[11px] leading-relaxed text-mint-100">
        <code>{chart}</code>
      </pre>
    )}
  </figure>
  );
}
