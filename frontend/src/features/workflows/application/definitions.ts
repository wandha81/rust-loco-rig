import type { ActionResult } from "@/shared/result";

/**
 * Persistence for the `/workflow` documentation diagrams. A saved node never starts an agent,
 * tool or meeting: these are records, and the graph arrives from a browser or an imported file,
 * so it is validated again on the server before any write.
 */

export interface WorkflowDraft<G = unknown> {
  name: string;
  description: string;
  category: string;
  graph: G;
}

/** The part of a workflow these use cases read; the full DTO satisfies it. */
export interface WorkflowRecord {
  id: number;
  name: string;
  description: string;
  category: string;
}

export type WorkflowTextKind = "name" | "description" | "category";

export interface WorkflowPorts<D extends WorkflowRecord, G> {
  /** Trim-and-cap, with the caps staying in the format library rather than restated here. */
  text(value: unknown, kind: WorkflowTextKind): string;
  graph(value: unknown): { ok: true; graph: G } | { ok: false; error: string };
  /** Accepts an exported workflow file or a bare graph; the library owns the shape rules. */
  imported(value: unknown): { ok: true; payload: WorkflowDraft<G> } | { ok: false; error: string };
  create(input: WorkflowDraft<G>): Promise<D>;
  update(id: number, input: WorkflowDraft<G>): Promise<D | null>;
  remove(id: number): Promise<"deleted" | "template" | "missing">;
}

export const WORKFLOW_ID_REFUSAL = "That workflow could not be identified.";
export const WORKFLOW_NAME_REFUSAL = "Give the workflow a name before saving.";
export const WORKFLOW_MISSING_REFUSAL = "That workflow no longer exists. Reload the page and try again.";
export const WORKFLOW_GONE_REFUSAL = "That workflow no longer exists.";
export const WORKFLOW_TEMPLATE_REFUSAL =
  "Seeded templates cannot be deleted. Import a copy if you want a separate version.";

const validId = (id: number) => Number.isSafeInteger(id) && id > 0;

/** Create when the id is null, otherwise update in place. An absent category becomes "Custom". */
export async function saveWorkflowDefinition<D extends WorkflowRecord, G>(
  input: { id: number | null; name: unknown; description: unknown; category: unknown; graph: unknown },
  ports: WorkflowPorts<D, G>,
): Promise<ActionResult<D>> {
  const id = input?.id;
  if (id !== null && !validId(id as number)) return { ok: false, error: WORKFLOW_ID_REFUSAL };
  const name = ports.text(input?.name, "name");
  if (!name) return { ok: false, error: WORKFLOW_NAME_REFUSAL };
  const description = ports.text(input?.description, "description");
  const category = ports.text(input?.category, "category") || "Custom";
  const graph = ports.graph(input?.graph);
  if (!graph.ok) return { ok: false, error: graph.error };
  const saved = id === null
    ? await ports.create({ name, description, category, graph: graph.graph })
    : await ports.update(id as number, { name, description, category, graph: graph.graph });
  if (!saved) return { ok: false, error: WORKFLOW_MISSING_REFUSAL };
  return { ok: true, data: saved };
}

/** Import an exported workflow file as a new definition. */
export async function importWorkflowDefinition<D extends WorkflowRecord, G>(
  input: { payload: unknown },
  ports: WorkflowPorts<D, G>,
): Promise<ActionResult<D>> {
  const imported = ports.imported(input?.payload);
  if (!imported.ok) return { ok: false, error: imported.error };
  const saved = await ports.create(imported.payload);
  return { ok: true, data: saved };
}

/** Remove one definition; seeded templates are refused rather than deleted. */
export async function deleteWorkflowDefinition<D extends WorkflowRecord, G>(
  id: number,
  ports: WorkflowPorts<D, G>,
): Promise<ActionResult> {
  if (!validId(id)) return { ok: false, error: WORKFLOW_ID_REFUSAL };
  const result = await ports.remove(id);
  if (result === "missing") return { ok: false, error: WORKFLOW_GONE_REFUSAL };
  if (result === "template") return { ok: false, error: WORKFLOW_TEMPLATE_REFUSAL };
  return { ok: true, data: null };
}
