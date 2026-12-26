import type { Metadata } from "next";
import { redirect } from "next/navigation";
import EmployeeGateForm from "@/features/employee/ui/EmployeeGateForm";
import EmployeeDisabled from "@/features/employee/ui/EmployeeDisabled";
import EmployeeWorkstationView from "@/features/employee/ui/EmployeeWorkstationView";
import { getEmployeeSession } from "@/features/employee";
import { isEmployeeViewEnabled } from "@/features/employee";
import { getEmployeeDeskProjection } from "@/features/employee";
import { getSmartWorkstationData } from "@/features/employee";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Smart workstation" };

export default async function SmartWorkstationPage() {
  if (!isEmployeeViewEnabled()) return <EmployeeDisabled />;
  const session = await getEmployeeSession();
  if (!session) {
    return (
      <main className="min-h-dvh bg-paper px-4 py-10 sm:grid sm:place-items-center sm:px-6">
        <section className="card mx-auto w-full max-w-md p-6 sm:p-8">
          <p className="eyebrow">RIMORA · Smart workstation</p>
          <h1 className="mt-2 font-display text-3xl font-bold tracking-tight">Your office, at a glance</h1>
          <p className="mt-3 text-[14px] leading-relaxed text-ink-2">
            Sign in with the same Workspace ID, Employee ID and password you use at <code className="font-mono text-[12px]">/employee</code>. Your session and password stay the same.
          </p>
          <EmployeeGateForm returnTo="smart-workstation" />
        </section>
      </main>
    );
  }
  if (session.mustChangePassword) redirect(`/employee/${session.employeeId}/password?returnTo=smart-workstation`);

  const [projection, data] = await Promise.all([
    getEmployeeDeskProjection(session),
    getSmartWorkstationData(session),
  ]);
  if (!projection) redirect("/smart-workstation");
  return <EmployeeWorkstationView projection={projection} smartMode smartData={data} />;
}
