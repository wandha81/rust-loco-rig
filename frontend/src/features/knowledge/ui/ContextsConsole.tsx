"use client";

import { useContextsConsole, type ContextsConsoleProps } from "./use-contexts-console";
import { ContextsConsoleHeader } from "./ContextsConsoleHeader";
import { ContextsSharedSection } from "./ContextsSharedSection";
import { ContextsRankSection } from "./ContextsRankSection";

export function ContextsConsole(props: ContextsConsoleProps) {
  const panel = useContextsConsole(props);
  return (
    <div className="mx-auto w-full max-w-[1180px] px-4 py-8 sm:px-8 lg:py-12">
      <ContextsConsoleHeader panel={panel} />
      <ContextsSharedSection panel={panel} />
      <ContextsRankSection panel={panel} />
    </div>
  );
}
