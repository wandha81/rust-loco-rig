/**
 * Shared leaves for the visual guide: source-size/debounce budgets and
 * the pasted-source unwrapping + file-name helpers. Extracted verbatim
 * (slice 4at).
 */
export const MAX_SOURCE_BYTES = 400_000;
export const RENDER_DELAY_MS = 450;

/** Accepts a fenced Markdown block as well as a bare `.mmd` source. */
export function unwrapMermaidSource(text: string): string {
  const fenced = text.match(/```(?:mermaid)?[ \t]*\r?\n([\s\S]*?)```/i);
  return (fenced ? fenced[1] : text).trim();
}

export function baseName(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim() || "Pasted chart";
}
