"use client";

import { Mic } from "lucide-react";
import { VOICE_HUD_LABELS } from "./employee-workstation-helpers";
import type { EmployeeWorkstationViewModel } from "./use-employee-workstation-view";

/**
 The HUD pill: voice turns announce themselves outside the chat panel too.
 */
export function WorkstationHud({ panel }: { panel: EmployeeWorkstationViewModel }) {
  const { voicePhase } = panel;
  return (
    <>
    {/* HUD pill: voice turns announce themselves outside the chat panel too. */}
    {voicePhase !== "idle" ? (
      <div className="pointer-events-none absolute left-1/2 top-[4.5rem] z-10 -translate-x-1/2 sm:top-4" role="status" aria-live="polite">
        <div className="flex items-center gap-2 rounded-full border border-mint-600 bg-surface/95 py-1.5 pl-3 pr-4 shadow-float backdrop-blur-xl">
          <span className="relative flex size-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-mint-500 opacity-75" />
            <span className="relative inline-flex size-2.5 rounded-full bg-mint-600" />
          </span>
          <Mic size={13} aria-hidden="true" className="text-mint-800" />
          <span className="whitespace-nowrap text-[11px] font-bold uppercase tracking-wider text-mint-800">{VOICE_HUD_LABELS[voicePhase]}</span>
        </div>
      </div>
    ) : null}
    </>
  );
}
