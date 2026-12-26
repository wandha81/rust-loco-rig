import type { Metadata } from "next";
import { SkillsConsole } from "@/features/knowledge/ui/SkillsConsole";
import { loadSkillsData } from "@/features/knowledge/server/loaders";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Skills" };

/**
 * Skills management: every skill, its definition and the bots that carry it.
 * Definitions are what the bots are told to do with a skill, so this page is the
 * single place the CEO edits them.
 */
export default async function SkillsPage() {
  const { skills, agents } = await loadSkillsData();
  return <SkillsConsole skills={skills} agents={agents} />;
}
