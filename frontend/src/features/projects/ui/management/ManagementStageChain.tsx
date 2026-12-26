"use client";

import { MANAGEMENT_STYLE_META } from "@/features/projects";
import { type ManagementStyleKey } from "@/shared/management-style";;

/**
 The seven-stage chain diagram for a management style.
 */
export function StageChain({ style }: { style: ManagementStyleKey }) {
  const meta = MANAGEMENT_STYLE_META[style];
  return (
    <ol className="flex flex-wrap items-center gap-1.5" aria-label={`${meta.name} stage chain`}>
      {meta.stages.map((stage, index) => (
        <li key={stage.name} className="flex items-center gap-1.5">
          <span
            className="inline-flex items-center gap-1 rounded-full bg-surface px-2 py-1 text-[11px] font-semibold text-ink-2 ring-1 ring-line ring-inset"
            title={`Gate: ${stage.gate}`}
          >
            <span className="font-mono text-[10px] text-ink-3">{index + 1}</span>
            {stage.name}
          </span>
          {index < meta.stages.length - 1 && <span className="text-[11px] text-ink-3" aria-hidden="true">→</span>}
        </li>
      ))}
    </ol>
  );
}
