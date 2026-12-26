"use client";

import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";

export function PanelHeader({
  onBack,
  backLabel = "Back to overview",
  children,
}: {
  onBack: () => void;
  backLabel?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 border-b border-line px-4 py-3">
      <button
        type="button"
        onClick={onBack}
        className="grid size-11 shrink-0 place-items-center rounded-xl text-ink-2 hover:bg-paper hover:text-ink"
        aria-label={backLabel}
      >
        <ArrowLeft size={19} aria-hidden="true" />
      </button>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export function Bubble({ children }: { children: ReactNode }) {
  return (
    <div className="rise max-w-[92%] rounded-2xl rounded-tl-md border border-line bg-paper px-4 py-3 text-[15px] leading-relaxed text-ink">
      {children}
    </div>
  );
}
