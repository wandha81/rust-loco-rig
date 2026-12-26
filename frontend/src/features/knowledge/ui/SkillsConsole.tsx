"use client";

import { useSkillsConsole, type SkillsConsoleProps } from "./use-skills-console";
import { SkillsConsoleHeader } from "./SkillsConsoleHeader";
import { SkillsCreateSection } from "./SkillsCreateSection";
import { SkillsLibrarySection } from "./SkillsLibrarySection";

export type { SkillsConsoleProps } from "./use-skills-console";

export function SkillsConsole(props: SkillsConsoleProps) {
  const panel = useSkillsConsole(props);
  return (
    <div className="mx-auto w-full max-w-[1120px] px-4 py-8 sm:px-8 lg:py-12">
      <SkillsConsoleHeader panel={panel} />
      <SkillsCreateSection panel={panel} />
      <SkillsLibrarySection panel={panel} />
    </div>
  );
}
