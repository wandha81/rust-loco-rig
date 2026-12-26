"use client";

import { MessageSquare } from "lucide-react";
import { BotAvatar } from "@/features/agents/ui/BotAvatar";
import type { EmployeeWorkstationViewModel } from "./use-employee-workstation-view";

/**
 Bottom-left: who and where you are, and how to reach your assistant.
 */
export function WorkstationPresence({ panel }: { panel: EmployeeWorkstationViewModel }) {
  const { chatOpen, setChatOpen, employee, bot, botFirstName } = panel;
  return (
    <>
    {/* Bottom-left: who and where you are, and how to reach your assistant. */}
    <section className="pointer-events-none absolute bottom-4 left-4 z-10 max-w-xs">
      <div className="pointer-events-auto rounded-2xl border border-line bg-surface/90 p-4 shadow-float backdrop-blur-xl">
        <p className="eyebrow">{employee.department || "Your desk"}</p>
        <h1 className="mt-1 font-display text-lg font-bold leading-tight text-ink">{employee.fullName}</h1>
        <p className="text-[12px] text-ink-2">{employee.title || "Employee"} · you</p>
        <div className="mt-3 flex items-center gap-3 border-t border-line pt-3">
          <BotAvatar agent={bot} size={44} />
          <div className="min-w-0">
            <p className="truncate text-[14px] font-bold text-ink">{bot.name}</p>
            <p className="truncate text-[11px] text-ink-2">your AI assistant</p>
          </div>
        </div>
        {!chatOpen ? (
          <button type="button" onClick={() => setChatOpen(true)} className="btn btn-primary mt-3 w-full justify-center">
            <MessageSquare size={16} aria-hidden="true" />
            Talk to {botFirstName}
          </button>
        ) : null}
      </div>
    </section>
    </>
  );
}
