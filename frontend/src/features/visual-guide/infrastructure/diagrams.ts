import "server-only";
import { desc, eq } from "drizzle-orm";
import {db} from "@/platform/db/client";
import { mermaidDiagrams } from "@/platform/db/schema/index";
import { ensureSeed } from "@/features/workspace/server/seed-actions";
import { normalizeMermaidDiagramInput, type MermaidDiagramInput, type SavedMermaidDiagram } from "../domain/diagram-format";

function toDTO(row: typeof mermaidDiagrams.$inferSelect): SavedMermaidDiagram {
  return {
    id: row.id,
    title: row.title,
    caption: row.caption,
    source: row.source,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listMermaidDiagrams(): Promise<SavedMermaidDiagram[]> {
  await ensureSeed();
  const rows = await db.select().from(mermaidDiagrams).orderBy(desc(mermaidDiagrams.updatedAt), desc(mermaidDiagrams.id));
  return rows.map(toDTO);
}

export async function createMermaidDiagram(input: MermaidDiagramInput): Promise<SavedMermaidDiagram> {
  const [row] = await db
    .insert(mermaidDiagrams)
    .values({ title: input.title, caption: input.caption, source: input.source })
    .returning();
  return toDTO(row);
}

export async function updateMermaidDiagram(id: number, input: MermaidDiagramInput): Promise<SavedMermaidDiagram | null> {
  const [row] = await db
    .update(mermaidDiagrams)
    .set({ title: input.title, caption: input.caption, source: input.source, updatedAt: new Date() })
    .where(eq(mermaidDiagrams.id, id))
    .returning();
  return row ? toDTO(row) : null;
}

export async function deleteMermaidDiagram(id: number): Promise<boolean> {
  const [row] = await db.delete(mermaidDiagrams).where(eq(mermaidDiagrams.id, id)).returning({ id: mermaidDiagrams.id });
  return Boolean(row);
}

export const diagramRepository = {
  validate: normalizeMermaidDiagramInput,
  create: createMermaidDiagram,
  update: updateMermaidDiagram,
  remove: deleteMermaidDiagram,
};
