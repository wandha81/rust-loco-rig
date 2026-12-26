import type { Metadata } from "next";
import StaffingView from "@/features/workspace/ui/staffing/StaffingView";
import { loadStaffingData } from "@/features/workspace/server/loaders";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Staffing & dress code" };

export default async function StaffingPage() {
  const { departments, agents, dressCodeDays } = await loadStaffingData();
  const today = new Date().toISOString().slice(0, 10);

  return (
    <StaffingView
      departments={departments}
      agents={agents}
      dressCodeDays={dressCodeDays}
      today={today}
    />
  );
}
