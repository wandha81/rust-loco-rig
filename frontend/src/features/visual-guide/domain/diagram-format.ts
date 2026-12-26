/**
 * Client-safe shape for a saved Mermaid diagram on `/visual-guide`.
 *
 * The source is documentation text: it is stored, re-rendered with Mermaid's strict security
 * level, and never executed as HTML or as an instruction to an agent.
 */

export const MERMAID_DIAGRAM_TITLE_MAX = 120;
export const MERMAID_DIAGRAM_CAPTION_MAX = 400;
export const MERMAID_DIAGRAM_SOURCE_MAX = 400_000;

export interface SavedMermaidDiagram {
  id: number;
  title: string;
  caption: string;
  source: string;
  createdAt: string;
  updatedAt: string;
}

export type MermaidDiagramInput = {
  title: string;
  caption: string;
  source: string;
};

export function normalizeMermaidDiagramInput(input: {
  title?: unknown;
  caption?: unknown;
  source?: unknown;
}): { ok: true; value: MermaidDiagramInput } | { ok: false; error: string } {
  const title = typeof input?.title === "string" ? input.title.trim().slice(0, MERMAID_DIAGRAM_TITLE_MAX) : "";
  const caption = typeof input?.caption === "string" ? input.caption.trim().slice(0, MERMAID_DIAGRAM_CAPTION_MAX) : "";
  const source = typeof input?.source === "string" ? input.source.trim() : "";

  if (!title) return { ok: false, error: "Give the diagram a title before saving." };
  if (!source) return { ok: false, error: "The Mermaid source is empty." };
  if (source.length > MERMAID_DIAGRAM_SOURCE_MAX) {
    return { ok: false, error: "That Mermaid source is too large to save." };
  }

  return { ok: true, value: { title, caption, source } };
}
