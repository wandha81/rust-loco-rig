"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Chip, PageHeader } from "@/components/ui";
import { GUIDE_DIAGRAMS } from "@/features/visual-guide/ui/diagrams";
import type { VisualGuideViewModel } from "./use-visual-guide-view";

/**
 The visual-guide header: page title and trust badge row.
 */
export function VisualGuideHeader({ panel }: { panel: VisualGuideViewModel }) {
  const { source, title, savedDiagrams } = panel;
  return (
    <>
    <PageHeader eyebrow="Visual guide" title="Mermaid charts, in one place">
      Every Mermaid diagram now lives here. Pick one from the repository library, open a{" "}
      <code className="font-mono text-[12px]">.mmd</code> / Markdown file, or paste a chart from the
      clipboard. Sources render with Mermaid&apos;s strict security level, so labels stay plain text and no
      diagram can run a click handler or inject HTML. Edit any source and save it to the workspace database,
      then reopen it from <strong className="font-semibold text-ink">Saved diagrams</strong>.
    </PageHeader>

    <div className="mt-4 flex flex-wrap items-center gap-2 text-[12px]">
      <Chip tone="mint" dot>
        {GUIDE_DIAGRAMS.length} repository diagrams
      </Chip>
      <Chip tone="lake">{savedDiagrams.length} saved</Chip>
      <Chip tone="plum">File, clipboard and editor input</Chip>
      <Link href="/workflow" className="inline-flex items-center gap-1 rounded-full bg-paper px-2.5 py-1 font-semibold text-ink-2 ring-1 ring-line ring-inset hover:text-ink">
        Workflow diagrams
        <ArrowUpRight size={12} aria-hidden="true" />
      </Link>
      <Link href="/guide" className="inline-flex items-center gap-1 rounded-full bg-paper px-2.5 py-1 font-semibold text-ink-2 ring-1 ring-line ring-inset hover:text-ink">
        Back to the guide
        <ArrowUpRight size={12} aria-hidden="true" />
      </Link>
    </div>
    </>
  );
}
