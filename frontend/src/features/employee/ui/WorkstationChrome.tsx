"use client";

import { LogOut } from "lucide-react";
import { employeeSignOutAction } from "@/features/employee/server/principal-actions";
import type { EmployeeWorkstationViewModel } from "./use-employee-workstation-view";

/**
 The top chrome: workspace identity, employee identity, and sign-out.
 */
export function WorkstationChrome({ panel }: { panel: EmployeeWorkstationViewModel }) {
  const { view, employee, workspaceLabel, workstation, smartMode } = panel;
  return (
    <>
    {/* Top chrome: workspace identity, employee identity, sign-out. */}
    <header className="pointer-events-none absolute left-0 right-0 top-0 z-10 flex items-start justify-between gap-3 p-4">
      <div className="pointer-events-auto flex items-center gap-3 rounded-2xl border border-line bg-surface/90 px-4 py-2.5 shadow-float backdrop-blur-xl">
        <span className="grid size-9 place-items-center rounded-xl bg-mint-400 font-display text-sm font-extrabold text-on-accent" aria-hidden="true">R</span>
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-[13px] font-bold text-ink">
            RIMORA
            <span className="rounded-full bg-mint-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-mint-800">{smartMode ? "Smart workstation" : "Employee view"}</span>
          </p>
          <p className="font-mono text-[11px] text-ink-3">{workspaceLabel}</p>
        </div>
      </div>
      <form action={employeeSignOutAction} className="pointer-events-auto">
        <input type="hidden" name="returnTo" value={smartMode ? "smart-workstation" : "employee"} />
        <button
          type="submit"
          className="btn btn-outline flex items-center gap-2 border-line bg-surface/90 px-4 backdrop-blur-xl"
          aria-label="Sign out of your workstation"
        >
          <LogOut size={15} aria-hidden="true" />
          <span className="hidden sm:inline">Sign out</span>
        </button>
      </form>
    </header>
    </>
  );
}
