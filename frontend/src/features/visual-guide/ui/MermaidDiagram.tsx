"use client";

import { useMermaidDiagram, type MermaidDiagramProps } from "./use-mermaid-diagram";
import { MermaidDiagramView } from "./MermaidDiagramView";

/**
 * Renders one Mermaid chart for the visual guide: strict-mode lazy
 * rendering from useMermaidDiagram, figure JSX from MermaidDiagramView
 * (slice 4au).
 */
export function MermaidDiagram(props: MermaidDiagramProps) {
  const panel = useMermaidDiagram(props);
  return <MermaidDiagramView panel={panel} />;
}
