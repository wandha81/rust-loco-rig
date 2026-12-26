"use client";

import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Map } from "lucide-react";
import { MoveButton } from "@/features/tour/ui/TourView";
import type { EmployeeWorkstationViewModel } from "./use-employee-workstation-view";

/**
 Bottom-right: the shared-office view toggle and touch movement controls.
 */
export function WorkstationControls({ panel }: { panel: EmployeeWorkstationViewModel }) {
  const { view, press, chooseView, smartMode } = panel;
  return (
    <>
    {!smartMode ? (
      /* Bottom-right: shared-office view toggle and touch movement controls. */
      <div className="absolute right-3 bottom-28 z-10 flex flex-col gap-2 sm:right-5 sm:bottom-5">
        <div className="flex overflow-hidden rounded-xl border border-line bg-surface/95 shadow-float backdrop-blur-xl">
          <button type="button" className={`grid size-11 place-items-center ${view === "third" ? "bg-mint-100 text-mint-800" : "text-ink-2"}`} onClick={() => chooseView("third")} aria-label="Third-person view" aria-pressed={view === "third"}><Map size={18} aria-hidden="true" /></button>
          <button type="button" className={`grid size-11 place-items-center border-l border-line ${view === "first" ? "bg-mint-100 text-mint-800" : "text-ink-2"}`} onClick={() => chooseView("first")} aria-label="First-person view" aria-pressed={view === "first"}><span className="font-mono text-xs font-bold">1P</span></button>
        </div>
        <div className="grid grid-cols-3 gap-1.5 sm:hidden" aria-label="Movement controls">
          <span />
          <MoveButton label="Move forward" icon={<ArrowUp size={18} />} onPress={(down) => press("forward", down)} />
          <span />
          <MoveButton label="Turn left" icon={<ArrowLeft size={18} />} onPress={(down) => press("turnLeft", down)} />
          <MoveButton label="Move backward" icon={<ArrowDown size={18} />} onPress={(down) => press("backward", down)} />
          <MoveButton label="Turn right" icon={<ArrowRight size={18} />} onPress={(down) => press("turnRight", down)} />
        </div>
      </div>
    ) : null}
    </>
  );
}
