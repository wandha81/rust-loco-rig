import type { ActionResult } from "@/shared/result";

/**
 * Persistence for the Mermaid sources edited on `/visual-guide`. Saving never renders or
 * executes the diagram on the server; it stores validated text and nothing else.
 */

export interface DiagramDraft {
  title: string;
  caption: string;
  source: string;
}

/** The part of a saved diagram these use cases read; the full DTO satisfies it. */
export interface DiagramRecord {
  id: number;
  title: string;
  caption: string;
  source: string;
}

export interface DiagramPorts<D extends DiagramRecord = DiagramRecord> {
  /** The library owns the caps and the messages; the id shape is checked before this runs. */
  validate(input: { title?: unknown; caption?: unknown; source?: unknown }): { ok: true; value: DiagramDraft } | { ok: false; error: string };
  create(value: DiagramDraft): Promise<D>;
  update(id: number, value: DiagramDraft): Promise<D | null>;
  remove(id: number): Promise<boolean>;
}

export const DIAGRAM_ID_REFUSAL = "That diagram could not be identified.";
export const DIAGRAM_MISSING_REFUSAL = "That saved diagram no longer exists.";

/** Create when the id is null, otherwise update in place. */
export async function saveDiagram<D extends DiagramRecord>(
  input: { id: number | null; title: unknown; caption: unknown; source: unknown },
  ports: DiagramPorts<D>,
): Promise<ActionResult<D>> {
  const id = input?.id;
  if (id !== null && (!Number.isSafeInteger(id) || (id as number) <= 0)) {
    return { ok: false, error: DIAGRAM_ID_REFUSAL };
  }
  const normalized = ports.validate(input);
  if (!normalized.ok) return { ok: false, error: normalized.error };
  const saved = id === null
    ? await ports.create(normalized.value)
    : await ports.update(id as number, normalized.value);
  if (!saved) return { ok: false, error: DIAGRAM_MISSING_REFUSAL };
  return { ok: true, data: saved };
}

/** Remove one saved diagram; nothing else is touched. */
export async function deleteDiagram(id: number, ports: DiagramPorts): Promise<ActionResult> {
  if (!Number.isSafeInteger(id) || id <= 0) return { ok: false, error: DIAGRAM_ID_REFUSAL };
  const removed = await ports.remove(id);
  if (!removed) return { ok: false, error: DIAGRAM_MISSING_REFUSAL };
  return { ok: true, data: null };
}
