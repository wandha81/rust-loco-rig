"use client";

import { RotateCcw } from "lucide-react";
import { LocalTime } from "@/components/ui";
import { canManageProject, priorityLevelLabel } from "@/features/projects";
import type { DashboardViewModel } from "./use-dashboard-view";

/**
 The archived-projects section with restore actions.
 */
export function DashboardArchived({ panel }: { panel: DashboardViewModel }) {
  const { projectBusy, projectMessage, projects, archived, removeProject, role } = panel;
  return (
    <>
    {archived.length > 0 && (
      <section className="card mt-6 p-5" aria-labelledby="archived">
        <h2 id="archived" className="font-display text-lg font-bold">
          Archived projects
        </h2>
        <p className="mt-1 text-[13px] leading-relaxed text-ink-2">
          Removed projects keep their phases, reviews, reports, staffing and audit trail. Restore one if it comes back.
        </p>
        <ul className="mt-3 divide-y divide-line">
          {archived.map((p) => {
            const rule = canManageProject(role, p);
            return (
              <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5">
                <span className="rounded-md bg-paper px-1.5 py-0.5 font-mono text-[11px] font-semibold text-ink-2 ring-1 ring-line ring-inset">{p.code}</span>
                <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{p.name}</span>
                <span className="text-[12px] text-ink-3">
                  {priorityLevelLabel(p.priorityLevel)}
                  {p.archivedAt ? (
                    <>
                      {" · archived "}
                      <LocalTime iso={p.archivedAt} mode="datetime" />
                    </>
                  ) : null}
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={projectBusy === p.id}
                  title={rule.ok ? "Restore this project" : rule.error}
                  onClick={() => void removeProject(p, true)}
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  Restore
                </button>
                {projectMessage?.id === p.id && (
                  <p role={projectMessage.tone === "error" ? "alert" : "status"} className={`w-full text-[12px] font-medium ${projectMessage.tone === "error" ? "text-clay-800" : "text-mint-800"}`}>
                    {projectMessage.text}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    )}
    </>
  );
}
