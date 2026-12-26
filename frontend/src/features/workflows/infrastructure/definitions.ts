import "server-only";
import { and, asc, eq } from "drizzle-orm";
import {db} from "@/platform/db/client";
import { workflowDefinitions } from "@/platform/db/schema/index";
import { ensureSeed } from "@/features/workspace/server/seed-actions";
import { WORKFLOW_TEMPLATES } from "../domain/template";
import { UNIFIED_DELEGATION_GRAPH_NAME, UNIFIED_DELEGATION_GRAPH_PREVIOUS_NAME } from "../domain/template-unified";
import {
  WORKFLOW_CATEGORY_MAX,
  WORKFLOW_DESCRIPTION_MAX,
  WORKFLOW_NAME_MAX,
  emptyWorkflowGraph,
  normalizeWorkflowGraph,
  normalizeWorkflowImport,
  normalizeWorkflowText,
  type WorkflowDTO,
  type WorkflowGraph,
} from "../domain/workflow-format";

/** Database-backed workflow definitions for `/workflow`. */

let workflowSeedMemo: Promise<void> | null = null;

function parseGraph(value: string): WorkflowGraph {
  try {
    const parsed = normalizeWorkflowGraph(JSON.parse(value));
    return parsed.ok ? parsed.graph : emptyWorkflowGraph();
  } catch {
    return emptyWorkflowGraph();
  }
}

function toWorkflowDTO(row: typeof workflowDefinitions.$inferSelect): WorkflowDTO {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    category: row.category,
    graph: parseGraph(row.graphJson),
    isTemplate: row.isTemplate,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** One-time display renames for seeded templates, keyed by slug. Applied only while a row still
 * carries the exact previously-seeded name, so a user-edited template is never overwritten. */
const WORKFLOW_TEMPLATE_RENAMES: Record<string, { from: string; to: string }> = {
  "unified-delegation-otel": { from: UNIFIED_DELEGATION_GRAPH_PREVIOUS_NAME, to: UNIFIED_DELEGATION_GRAPH_NAME },
};

/** Seeds the documentation templates once per slug; an edited template is never overwritten. */
export async function ensureWorkflowSeed(): Promise<void> {
  if (!workflowSeedMemo) {
    workflowSeedMemo = (async () => {
      await ensureSeed();
      const existing = await db.select({ slug: workflowDefinitions.slug, name: workflowDefinitions.name }).from(workflowDefinitions);
      const known = new Set(existing.flatMap((row) => (row.slug ? [row.slug] : [])));
      const missing = WORKFLOW_TEMPLATES.filter((template) => !known.has(template.slug));
      if (!missing.length) return;
      await db
        .insert(workflowDefinitions)
        .values(
          missing.map((template) => ({
            slug: template.slug,
            name: template.name,
            description: template.description,
            category: template.category,
            graphJson: JSON.stringify(template.graph),
            isTemplate: true,
          })),
        )
        .onConflictDoNothing();
      for (const row of existing) {
        const rename = row.slug ? WORKFLOW_TEMPLATE_RENAMES[row.slug] : undefined;
        if (rename && row.name === rename.from) {
          await db.update(workflowDefinitions)
            .set({ name: rename.to, updatedAt: new Date() })
            .where(and(eq(workflowDefinitions.slug, row.slug as string), eq(workflowDefinitions.name, rename.from)));
        }
      }
    })().catch((error) => {
      workflowSeedMemo = null;
      throw error;
    });
  }
  return workflowSeedMemo;
}

export async function listWorkflows(): Promise<WorkflowDTO[]> {
  await ensureWorkflowSeed();
  const rows = await db
    .select()
    .from(workflowDefinitions)
    .orderBy(asc(workflowDefinitions.category), asc(workflowDefinitions.name));
  return rows.map(toWorkflowDTO);
}

export async function getWorkflow(id: number): Promise<WorkflowDTO | null> {
  await ensureWorkflowSeed();
  const [row] = await db.select().from(workflowDefinitions).where(eq(workflowDefinitions.id, id)).limit(1);
  return row ? toWorkflowDTO(row) : null;
}

export async function getWorkflowBySlug(slug: string): Promise<WorkflowDTO | null> {
  await ensureWorkflowSeed();
  const [row] = await db.select().from(workflowDefinitions).where(eq(workflowDefinitions.slug, slug)).limit(1);
  return row ? toWorkflowDTO(row) : null;
}

export interface SaveWorkflowInput {
  id: number | null;
  name: string;
  description: string;
  category: string;
  graph: WorkflowGraph;
}

export async function createWorkflow(input: Omit<SaveWorkflowInput, "id">): Promise<WorkflowDTO> {
  const [row] = await db
    .insert(workflowDefinitions)
    .values({
      slug: null,
      name: input.name,
      description: input.description,
      category: input.category,
      graphJson: JSON.stringify(input.graph),
      isTemplate: false,
    })
    .returning();
  return toWorkflowDTO(row);
}

export async function updateWorkflow(id: number, input: Omit<SaveWorkflowInput, "id">): Promise<WorkflowDTO | null> {
  const [row] = await db
    .update(workflowDefinitions)
    .set({
      name: input.name,
      description: input.description,
      category: input.category,
      graphJson: JSON.stringify(input.graph),
      updatedAt: new Date(),
    })
    .where(eq(workflowDefinitions.id, id))
    .returning();
  return row ? toWorkflowDTO(row) : null;
}

export async function deleteWorkflow(id: number): Promise<"deleted" | "template" | "missing"> {
  const [row] = await db.select({ isTemplate: workflowDefinitions.isTemplate }).from(workflowDefinitions).where(eq(workflowDefinitions.id, id)).limit(1);
  if (!row) return "missing";
  if (row.isTemplate) return "template";
  await db.delete(workflowDefinitions).where(eq(workflowDefinitions.id, id));
  return "deleted";
}

const caps = { name: WORKFLOW_NAME_MAX, description: WORKFLOW_DESCRIPTION_MAX, category: WORKFLOW_CATEGORY_MAX };

/** The application port over the persistence helpers above. */
export const workflowRepository = {
  text: (value: unknown, kind: keyof typeof caps) => normalizeWorkflowText(value, caps[kind]),
  graph: normalizeWorkflowGraph,
  imported: normalizeWorkflowImport,
  create: createWorkflow,
  update: updateWorkflow,
  remove: deleteWorkflow,
};
