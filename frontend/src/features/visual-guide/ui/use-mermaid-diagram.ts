"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { renderMermaidSvg } from "./mermaid-client";
import { createMermaidViewerState, MERMAID_VIEWER_PAN_STEP, panMermaidViewer, zoomMermaidViewerIn, zoomMermaidViewerOut, type MermaidViewerState } from "./mermaid-viewer";
import { fitMermaidSvg, fitRenderedSvgElement } from "./mermaid-svg-fit";

/**
 * Monotonic render-attempt counter shared by every diagram instance:
 * only the latest attempt for a chart may commit its SVG.
 */
let renderSequence = 0;

export interface MermaidDiagramProps {
  chart: string;
  title: string;
  caption?: string;
}

export type MermaidDiagramModel = ReturnType<typeof useMermaidDiagram>;

/**
 * MermaidDiagram state: lazy strict-mode rendering, pan/zoom viewer
 * state, and keyboard/pointer navigation. Extracted verbatim
 * (slice 4au); JSX lives in MermaidDiagramView.
 */
export function useMermaidDiagram({ chart, title, caption }: MermaidDiagramProps) {
  const reactId = useId();
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showSource, setShowSource] = useState(false);
  const [viewerState, setViewerState] = useState<MermaidViewerState>(() => createMermaidViewerState());
  const [dragging, setDragging] = useState(false);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const figureRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ pointerId: number; lastX: number; lastY: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const id = `rimora-mermaid-${reactId.replace(/[^a-zA-Z0-9_-]/g, "")}-${++renderSequence}`;
    (async () => {
      try {
        const rendered = await renderMermaidSvg(id, chart, "guide-light");
        if (cancelled) return;
        setSvg(fitMermaidSvg(rendered));
        setError(null);
        setViewerState(createMermaidViewerState());
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "The diagram could not be rendered.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [chart, reactId]);

  useLayoutEffect(() => {
    const rendered = figureRef.current?.querySelector("svg");
    if (rendered instanceof SVGSVGElement) fitRenderedSvgElement(rendered);
  }, [svg]);

  const handlePan = useCallback((dx: number, dy: number) => {
    setViewerState((prev) => panMermaidViewer(prev, dx, dy));
  }, []);

  const handleZoomIn = useCallback(() => {
    setViewerState((prev) => zoomMermaidViewerIn(prev));
  }, []);

  const handleZoomOut = useCallback(() => {
    setViewerState((prev) => zoomMermaidViewerOut(prev));
  }, []);

  const handleReset = useCallback(() => {
    setViewerState(createMermaidViewerState());
  }, []);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || !svg) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      if (event.deltaY < 0) {
        setViewerState((prev) => zoomMermaidViewerIn(prev));
      } else if (event.deltaY > 0) {
        setViewerState((prev) => zoomMermaidViewerOut(prev));
      }
    };
    viewport.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      viewport.removeEventListener("wheel", onWheel);
    };
  }, [svg]);

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    dragRef.current = { pointerId: event.pointerId, lastX: event.clientX, lastY: event.clientY };
    setDragging(true);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Ignore synthetic events without active pointer capture support.
    }
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const active = dragRef.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const dx = event.clientX - active.lastX;
    const dy = event.clientY - active.lastY;
    active.lastX = event.clientX;
    active.lastY = event.clientY;
    if (dx !== 0 || dy !== 0) {
      handlePan(dx, dy);
    }
  };

  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore release errors when pointer already left capture.
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    switch (event.key) {
      case "ArrowLeft":
        event.preventDefault();
        handlePan(-MERMAID_VIEWER_PAN_STEP, 0);
        break;
      case "ArrowRight":
        event.preventDefault();
        handlePan(MERMAID_VIEWER_PAN_STEP, 0);
        break;
      case "ArrowUp":
        event.preventDefault();
        handlePan(0, -MERMAID_VIEWER_PAN_STEP);
        break;
      case "ArrowDown":
        event.preventDefault();
        handlePan(0, MERMAID_VIEWER_PAN_STEP);
        break;
      case "+":
      case "=":
        event.preventDefault();
        handleZoomIn();
        break;
      case "-":
      case "_":
        event.preventDefault();
        handleZoomOut();
        break;
      case "0":
        event.preventDefault();
        handleReset();
        break;
    }
  };

  return {
    svg, setSvg, error, setError, showSource, setShowSource, viewerState, setViewerState,
    dragging, setDragging, reactId, viewportRef, figureRef, dragRef, handlePan, handleZoomIn,
    handleZoomOut, handleReset, handlePointerDown, handlePointerMove, endDrag, handleKeyDown,
    chart, title, caption,
  };
}
