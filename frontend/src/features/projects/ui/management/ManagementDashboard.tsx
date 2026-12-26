"use client";

import { useManagementDashboard, type ManagementDashboardProps } from "./use-management-dashboard";
import { ManagementDashboardHeader } from "./ManagementDashboardHeader";
import { ManagementStyleSwitcher } from "./ManagementStyleSwitcher";
import { ManagementStylePanel } from "./ManagementStylePanel";
import { ManagementStyleCompare } from "./ManagementStyleCompare";

export default function ManagementDashboard(props: ManagementDashboardProps) {
  const panel = useManagementDashboard(props);
  return (
    <div className="mx-auto w-full max-w-[1240px] px-4 py-8 sm:px-8 lg:py-12">
      <ManagementDashboardHeader panel={panel} />
      <ManagementStyleSwitcher panel={panel} />
      <ManagementStylePanel panel={panel} />
      <ManagementStyleCompare panel={panel} />
    </div>
  );
}
