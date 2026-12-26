import "server-only";
import { db } from "@/platform/db/client";
import { scrumNotes } from "@/platform/db/schema/index";
import type { ScrumEntry } from "@/shared/scrum";

export type ScrumNoteRow = typeof scrumNotes.$inferSelect;

export interface InsertScrumNoteInput {
  projectId: number;
  leadName: string;
  summary: string;
  entries: ScrumEntry[];
  source: "model" | "local";
  sourceLabel: string;
}

export const scrumNoteRepository = {
  async insert(input: InsertScrumNoteInput): Promise<ScrumNoteRow> {
    const [row] = await db
      .insert(scrumNotes)
      .values({
        projectId: input.projectId,
        leadName: input.leadName,
        summary: input.summary.slice(0, 2000),
        entries: input.entries,
        source: input.source,
        sourceLabel: input.sourceLabel,
      })
      .returning();
    return row;
  },
};
