"use client";

import Link from "next/link";
import { Chip, PageHeader } from "@/components/ui";
import type { SkillsConsoleModel } from "./use-skills-console";

/**
 The skills console header: page title and summary badge row.
 */
export function SkillsConsoleHeader({ panel }: { panel: SkillsConsoleModel }) {
  const { message, skills, agents, categories, assignments, defined } = panel;
  return (
    <>
    <PageHeader eyebrow="CEO console · Skills" title="AI skills and their definitions">
      A skill is what a bot knows how to do. Its definition is the instruction the bot receives whenever that skill is
      in play, so it is written once here and applied everywhere: chat, stand-ups, meetings and SDLC reports.
    </PageHeader>

    <div className="mt-4 flex flex-wrap items-center gap-2 text-[12px] text-ink-2">
      <Chip tone="mint" dot>
        {skills.length} skills · {defined} defined
      </Chip>
      <Chip tone="lake">{assignments} assignments</Chip>
      <Chip tone="neutral">{categories.length} categories</Chip>
      <Link href="/agents" className="ml-auto inline-flex items-center gap-1 font-semibold text-mint-800 hover:underline">
        Assign skills to a bot
      </Link>
    </div>

    {message && (
      <p role={message.tone === "error" ? "alert" : "status"} className={`mt-4 rounded-xl border px-3 py-2 text-[12px] leading-relaxed ${message.tone === "error" ? "border-clay-300 bg-clay-100 text-clay-800" : "border-mint-300 bg-mint-50 text-mint-800"}`}>
        {message.text}
      </p>
    )}
    </>
  );
}
