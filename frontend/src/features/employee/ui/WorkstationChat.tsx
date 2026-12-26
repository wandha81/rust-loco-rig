"use client";

import EmployeeChatPanel from "@/features/employee/ui/EmployeeChatPanel";
import type { EmployeeWorkstationViewModel } from "./use-employee-workstation-view";

/**
 The assistant chat panel and the shared-office walk hint.
 */
export function WorkstationChat({ panel }: { panel: EmployeeWorkstationViewModel }) {
  const { chatOpen, setChatOpen, setVoicePhase, employee, bot, smartMode } = panel;
  return (
    <>
    {chatOpen ? <EmployeeChatPanel key={employee.employeeId} bot={bot} accountId={employee.employeeId} onClose={() => setChatOpen(false)} onVoicePhaseChange={setVoicePhase} /> : null}
    {!smartMode ? <p className="pointer-events-none absolute bottom-4 right-4 z-10 hidden rounded-full border border-line bg-surface/80 px-3 py-1.5 text-[11px] font-medium text-ink-2 backdrop-blur-xl lg:block">Walk with W/A/S/D · drag to look · Esc closes chat</p> : null}
    </>
  );
}
