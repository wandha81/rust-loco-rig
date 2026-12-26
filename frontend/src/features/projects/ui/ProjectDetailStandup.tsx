"use client";

import { Users } from "lucide-react";
import { ScrumNotes } from "@/features/workspace/ui/office/ScrumPanel";
import type { ProjectDetailViewModel } from "./use-project-detail-view";

/**
 The latest stand-up summary.
 */
export function ProjectDetailStandup({ panel }: { panel: ProjectDetailViewModel }) {
  const { runStandup, standupBusy, standupError, byId, project, agents, role } = panel;
  return (
    <>
  <section aria-labelledby="latest-standup" className="card mt-6 p-5 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <h2 id="latest-standup" className="eyebrow">
        Latest stand-up
      </h2>
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        disabled={standupBusy === project.id}
        onClick={() => void runStandup(project.id)}
      >
        <Users size={15} aria-hidden="true" />
        {standupBusy === project.id ? "Collecting updates…" : "Run a stand-up"}
      </button>
    </div>
    {standupError?.id === project.id && (
      <p role="alert" className="error-text">
        {standupError.message}
      </p>
    )}
    <div className="mt-3">
      {project.lastScrum ? (
        <ScrumNotes note={project.lastScrum} agents={byId} />
      ) : (
        <p className="rounded-2xl border border-dashed border-line-2 p-4 text-sm leading-relaxed text-ink-2">
          No stand-up has been recorded for {project.name} yet. Run one here, or call the team into the
          Scrum room from the office view.
        </p>
      )}
    </div>
  </section>
    </>
  );
}
