import type { Metadata } from "next";
import { redirect } from "next/navigation";
import EmployeeDisabled from "@/features/employee/ui/EmployeeDisabled";
import EmployeeGateForm from "@/features/employee/ui/EmployeeGateForm";
import ModWorkspaceConsole from "@/features/employee/ui/ModWorkspaceConsole";
import { employeePasswordPath } from "@/features/employee";
import { isEmployeeViewEnabled } from "@/features/employee";
import { getEmployeeSession } from "@/features/employee";
import { getModWorkspaceTelemetry } from "@/features/employee";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "MOD Workspace · Holographic operations" };

export default async function ModWorkspacePage() {
  if (!isEmployeeViewEnabled()) return <EmployeeDisabled />;
  const session = await getEmployeeSession();
  if (!session) {
    return (
      <main className="min-h-dvh bg-[#020912] px-4 py-10 text-cyan-50 sm:grid sm:place-items-center sm:px-6">
        <section className="w-full max-w-md rounded-2xl border border-cyan-200/15 bg-[#061520] p-6 shadow-[0_24px_80px_rgba(0,0,0,.45)] sm:p-8">
          <p className="text-[10px] font-bold tracking-[.2em] text-cyan-200/70">RIMORA · MOD WORKSPACE</p>
          <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-white">Secure holographic workspace</h1>
          <p className="mt-3 text-[14px] leading-relaxed text-cyan-50/65">
            Sign in with the same Workspace ID, Employee ID and password used at <code className="font-mono text-[12px]">/smart-workstation</code>. This page uses the same employee session, password-change gate and private bot scope.
          </p>
          <EmployeeGateForm returnTo="mod-workspace" />
        </section>
      </main>
    );
  }
  if (session.mustChangePassword) redirect(employeePasswordPath(session.employeeId, "mod-workspace"));

  const telemetry = await getModWorkspaceTelemetry(session);
  return <ModWorkspaceConsole
    botId={session.bot.id}
    botName={session.bot.name}
    botTitle={session.bot.title}
    employeeName={session.fullName}
    department={session.department}
    workspaceLabel="Private employee telemetry"
    initialTelemetry={telemetry}
  />;
}
