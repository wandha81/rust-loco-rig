import type { Metadata } from "next";
import { redirect } from "next/navigation";
import EmployeeDisabled from "@/features/employee/ui/EmployeeDisabled";
import SmartWorkstationFloorplanEditor from "@/features/employee/ui/SmartWorkstationFloorplanEditor";
import { isEmployeeViewEnabled } from "@/features/employee";
import { getEmployeeSession } from "@/features/employee";
import { getEmployeeDeskProjection } from "@/features/employee";
import { getSmartWorkstationData } from "@/features/employee";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Smart workstation floorplan" };

export default async function SmartWorkstationFloorplanPage() {
  if (!isEmployeeViewEnabled()) return <EmployeeDisabled />;
  const session = await getEmployeeSession();
  if (!session) redirect("/smart-workstation");
  if (session.mustChangePassword) redirect(`/employee/${session.employeeId}/password?returnTo=smart-workstation`);

  const [projection, data] = await Promise.all([
    getEmployeeDeskProjection(session),
    getSmartWorkstationData(session),
  ]);
  if (!projection) redirect("/smart-workstation");
  return <SmartWorkstationFloorplanEditor projection={projection} data={data} />;
}
