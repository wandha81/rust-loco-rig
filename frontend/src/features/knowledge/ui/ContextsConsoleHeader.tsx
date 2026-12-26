"use client";

import { Chip, PageHeader } from "@/components/ui";
import { fmtDay } from "@/features/projects";
import type { ContextsConsoleModel } from "./use-contexts-console";

/**
 The contexts console header: page title and audience badge row.
 */
export function ContextsConsoleHeader({ panel }: { panel: ContextsConsoleModel }) {
  const { contexts, projects, agents, sharedContext, meetings } = panel;
  return (
    <>
    <PageHeader eyebrow="CEO console · Context" title="What the bots know">
      Two kinds of context reach a model call: one shared Markdown document that every bot receives, and rank-scoped
      documents that only the audience written on them — and the ranks above it — may read.
    </PageHeader>

    <div className="mt-4 flex flex-wrap items-center gap-2 text-[12px] text-ink-2">
      <Chip tone="mint" dot>
        {contexts.length} rank-scoped {contexts.length === 1 ? "document" : "documents"}
      </Chip>
      <Chip tone="lake">{sharedContext.updatedAt ? `Shared context saved ${fmtDay(sharedContext.updatedAt.slice(0, 10))}` : "Shared context not saved yet"}</Chip>
      <span className="ml-auto">
        {projects.filter((project) => !project.archivedAt).length} live projects · {agents.length} bots · {meetings.length} recent meetings
      </span>
    </div>
    </>
  );
}
