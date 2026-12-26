"use client";

import { useProjectDetailView, type ProjectDetailViewProps } from "./use-project-detail-view";
import { ProjectDetailOverview } from "./ProjectDetailOverview";
import { ProjectDetailRun } from "./ProjectDetailRun";
import { ProjectDetailTasks } from "./ProjectDetailTasks";
import { ProjectDetailStandup } from "./ProjectDetailStandup";

export default function ProjectDetailView(props: ProjectDetailViewProps) {
  const panel = useProjectDetailView(props);
  return (
    <div className="mx-auto w-full max-w-[1240px] px-4 py-8 sm:px-8 lg:py-12">
      <ProjectDetailOverview panel={panel} />
      <ProjectDetailRun panel={panel} />
      <ProjectDetailTasks panel={panel} />
      <ProjectDetailStandup panel={panel} />
    </div>
  );
}
