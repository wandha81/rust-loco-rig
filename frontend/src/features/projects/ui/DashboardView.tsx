"use client";

import { useDashboardView, type DashboardViewProps } from "./use-dashboard-view";
import { DashboardHeader } from "./DashboardHeader";
import { DashboardMain } from "./DashboardMain";
import { DashboardArchived } from "./DashboardArchived";

export default function DashboardView(props: DashboardViewProps) {
  const panel = useDashboardView(props);
  return (
    <div className="mx-auto w-full max-w-[1240px] px-4 py-8 sm:px-8 lg:py-12">
      <DashboardHeader panel={panel} />
      <DashboardMain panel={panel} />
      <DashboardArchived panel={panel} />
    </div>
  );
}
