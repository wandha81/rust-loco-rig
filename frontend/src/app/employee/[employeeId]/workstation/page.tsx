import type { Metadata } from "next";
import { redirect } from "next/navigation";
import EmployeeDisabled from "@/features/employee/ui/EmployeeDisabled";
import EmployeeWorkstationView from "@/features/employee/ui/EmployeeWorkstationView";
import { getEmployeeSession } from "@/features/employee";
import { isEmployeeViewEnabled } from "@/features/employee";
import { getEmployeeDeskProjection } from "@/features/employee";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your workstation" };

export default async function EmployeeWorkstationPage({
  params,
}: {
  params: Promise<{ employeeId: string }>;
}) {
  if (!isEmployeeViewEnabled()) return <EmployeeDisabled />;
  // The URL must name the signed-in employee; anything else bounces to the gate.
  const session = await getEmployeeSession();
  if (!session) redirect("/employee");
  const { employeeId } = await params;
  if (employeeId !== session.employeeId) redirect("/employee");
  if (session.mustChangePassword) redirect(`/employee/${session.employeeId}/password`);

  const projection = await getEmployeeDeskProjection(session);
  if (!projection) redirect("/employee");

  return <EmployeeWorkstationView projection={projection} />;
}
