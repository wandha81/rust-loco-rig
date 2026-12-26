"use client";

import { PageHeader } from "@/components/ui";
import DepartmentPlanner from "./DepartmentPlanner";
import DressCodePlanner from "./DressCodePlanner";
import type { DepartmentDTO } from "../../domain/departments";
import type { DressCodeDTO } from "../../domain/dress-code";
import type { AgentRosterDTO } from "@/features/agents";

export { DepartmentPlanner, DressCodePlanner };

export default function StaffingView({
  departments,
  agents,
  dressCodeDays,
  today,
}: {
  departments: DepartmentDTO[];
  agents: AgentRosterDTO[];
  dressCodeDays: DressCodeDTO[];
  today: string;
}) {
  return (
    <div className="mx-auto w-full max-w-[1240px] space-y-6 px-4 py-8 sm:px-8 lg:py-12">
      <PageHeader eyebrow="AI Team" title="Staffing &amp; dress code">
        Plan department structures, track required bot headcount against current roster allocations, and schedule
        company-wide dress codes.
      </PageHeader>
      <div className="space-y-6">
        <DepartmentPlanner departments={departments} agents={agents} />
        <DressCodePlanner initialDays={dressCodeDays} today={today} />
      </div>
    </div>
  );
}
