"use client";

import { useWorkflowView, type WorkflowViewProps } from "./use-workflow-view";
import { WorkflowMissing } from "./WorkflowMissing";
import { WorkflowViewHeader } from "./WorkflowViewHeader";
import { WorkflowViewLibrary } from "./WorkflowViewLibrary";

export type { WorkflowFocus } from "./workflow-view-helpers";

export default function WorkflowView(props: WorkflowViewProps) {
  const panel = useWorkflowView(props);
  if (panel.focus && panel.workflows.length === 0 && !panel.draft) {
    return <WorkflowMissing panel={panel} />;
  }
  return (
    <div className="mx-auto w-full max-w-[1480px] px-4 py-8 sm:px-8 lg:py-12">
      <WorkflowViewHeader panel={panel} />
      <WorkflowViewLibrary panel={panel} />
    </div>
  );
}
