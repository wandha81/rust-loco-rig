"use client";

import { useVisualGuideView, type VisualGuideViewProps } from "./use-visual-guide-view";
import { VisualGuideHeader } from "./VisualGuideHeader";
import { VisualGuideLibrary } from "./VisualGuideLibrary";
import { VisualGuideWorkspace } from "./VisualGuideWorkspace";

export default function VisualGuideView(props: VisualGuideViewProps) {
  const panel = useVisualGuideView(props);
  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 py-8 sm:px-8 lg:py-12">
      <VisualGuideHeader panel={panel} />
      <div className="mt-5 grid gap-4 lg:grid-cols-[minmax(0,19rem)_minmax(0,1fr)]">
        <VisualGuideLibrary panel={panel} />
        <VisualGuideWorkspace panel={panel} />
      </div>
    </div>
  );
}
