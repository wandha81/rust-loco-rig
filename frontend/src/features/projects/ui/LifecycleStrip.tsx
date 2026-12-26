"use client";

import { PHASE_STATUS_LABEL } from "@/shared/sdlc";
import { type ProjectDTO } from "../domain/project-dto";

/**
 The seven phase pips shown on every project card.
 */
/** The seven phase pips shown on every project card. */
export function LifecycleStrip({ project }: { project: ProjectDTO }) {
  return (
    <ol className="flex flex-wrap items-center gap-1.5" aria-label={`SDLC lifecycle of ${project.name}`}>
      {project.phases.map((phase) => (
        <li key={phase.phase}>
          <span
            className={`flex items-center gap-1.5 rounded-full px-2 py-1 text-[11px] font-semibold whitespace-nowrap ${
              phase.status === "pending"
                ? "bg-paper text-ink-3 ring-1 ring-line ring-inset"
                : phase.status === "completed"
                  ? "bg-mint-100 text-mint-800"
                  : phase.status === "review"
                    ? "bg-lake-100 text-lake-800"
                    : "bg-plum-100 text-plum-800"
            }`}
            title={`${phase.name}: ${PHASE_STATUS_LABEL[phase.status]}`}
          >
            <span className="font-mono">{phase.position}</span>
            {phase.name}
          </span>
        </li>
      ))}
    </ol>
  );
}
