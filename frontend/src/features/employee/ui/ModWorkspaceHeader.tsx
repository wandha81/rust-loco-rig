"use client";

import { Activity, ArrowLeft, BrainCircuit, Layers3, LogOut } from "lucide-react";
import Link from "next/link";
import { ThemeSwitcher } from "@/components/layout/ThemeSwitcher";
import { employeeSignOutAction } from "@/features/employee/server/principal-actions";
import type { ModWorkspaceModel } from "./use-mod-workspace";

export function ModWorkspaceHeader({ panel }: { panel: ModWorkspaceModel }) {
  const { botName, setPlanOpen, telemetry } = panel;
  return (
  <header className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between gap-3 px-3 py-3 sm:px-6 sm:py-4 lg:px-8">
    <div className="pointer-events-auto flex items-center gap-2 rounded-2xl border border-cyan-200/15 bg-[#061520]/85 px-2.5 py-2 shadow-[0_12px_50px_rgba(0,0,0,.3)] backdrop-blur-xl sm:gap-3 sm:px-4 sm:py-2.5">
      <div className="relative grid size-9 place-items-center rounded-xl border border-cyan-200/30 bg-cyan-300/10 text-cyan-100 shadow-[0_0_26px_rgba(80,230,255,.16)] sm:size-10"><Layers3 size={19} /><span className="absolute -right-1 -top-1 size-2 animate-pulse rounded-full bg-emerald-300 shadow-[0_0_10px_#57f5cc]" /></div>
      <div><p className="font-display text-xs font-extrabold tracking-[.15em] text-white sm:text-base sm:tracking-[.18em]">MOD<span className="text-cyan-300">{"//"}</span>WORKSPACE</p><p className="mt-0.5 hidden text-[9px] tracking-[.17em] text-cyan-100/50 sm:block">HOLOGRAPHIC WIDGET PLAN</p></div>
    </div>
    <div className="pointer-events-auto hidden items-center gap-2 lg:flex">
      <div className="flex items-center gap-2 rounded-lg border border-emerald-300/20 bg-[#061520]/75 px-3 py-2 text-[10px] tracking-wider text-emerald-100"><Activity size={13} className="text-emerald-300" /> OBSERVED · 24H{telemetry.truncated ? " · LATEST 500" : ""}</div>
      <div className="flex items-center gap-2 rounded-lg border border-violet-300/20 bg-[#061520]/75 px-3 py-2 text-[10px] tracking-wider text-violet-100"><BrainCircuit size={13} className="text-violet-300" /> MANAGER · {botName.toUpperCase().slice(0, 16)}</div>
    </div>
    <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-2">
      <ThemeSwitcher placement="header" />
      <button type="button" onClick={() => setPlanOpen(true)} className="flex h-9 items-center gap-1.5 rounded-lg border border-violet-200/25 bg-[#061520]/85 px-2.5 text-[9px] font-bold text-violet-50 hover:border-violet-200/50 sm:px-3 sm:text-[10px]"><Layers3 size={13} /><span>Widget plan</span></button>
      <Link href="/smart-workstation" className="hidden rounded-lg border border-cyan-200/15 bg-[#061520]/80 px-3 py-2 text-[10px] font-bold text-cyan-50 hover:border-cyan-200/40 sm:inline-flex"><ArrowLeft size={13} className="mr-1" /> Workstation</Link>
      <form action={employeeSignOutAction}><input type="hidden" name="returnTo" value="mod-workspace" /><button type="submit" className="flex h-9 items-center gap-2 rounded-lg border border-cyan-200/15 bg-[#061520]/80 px-2.5 text-[10px] font-bold text-cyan-50 hover:border-cyan-200/40 sm:px-3" aria-label="Sign out of MOD Workspace"><LogOut size={14} /><span className="hidden sm:inline">Sign out</span></button></form>
    </div>
  </header>
  );
}
