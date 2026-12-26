"use client";

import { BotAvatar } from "@/features/agents/ui/BotAvatar";
import { STATUS_META } from "@/features/projects/ui/task-status-meta";
import { type TaskStatus } from "@/shared/model";
import { TASK_STATUSES } from "@/shared/model";
import { TASK_STATUS_LABEL } from "../domain/project-dto";
import type { ProjectDetailViewModel } from "./use-project-detail-view";

/**
 The task list: status editing for each task.
 */
export function ProjectDetailTasks({ panel }: { panel: ProjectDetailViewModel }) {
  const { savingTask, taskError, byId, sorted, changeStatus, project, role } = panel;
  return (
    <>
  <section aria-labelledby="project-tasks" className="card mt-6 p-5 sm:p-6">
    <h2 id="project-tasks" className="eyebrow mb-2">
      Tasks
    </h2>
    {sorted.length === 0 ? (
      <p className="text-sm text-ink-2">This project has no tasks yet.</p>
    ) : (
      <ul className="divide-y divide-line">
        {sorted.map((t) => {
          const who = t.assigneeId ? byId.get(t.assigneeId) : undefined;
          return (
            <li key={t.id} className="py-3">
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:gap-4">
                <div className="min-w-0 flex-1">
                  <p
                    className={`text-[15px] leading-snug font-medium ${
                      t.status === "done" ? "text-ink-3 line-through decoration-line-2" : ""
                    }`}
                  >
                    {t.title}
                  </p>
                  <p className="mt-1 flex items-center gap-2 text-[12px] text-ink-3">
                    {who ? (
                      <>
                        <BotAvatar agent={who} size={18} />
                        <span className="text-ink-2">{who.name}</span>
                      </>
                    ) : (
                      <span>Unassigned</span>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{t.points} pts</span>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`size-2 shrink-0 rounded-full ${STATUS_META[t.status].bar}`} aria-hidden="true" />
                  <select
                    className="field min-h-10 w-full py-0 text-sm sm:w-40 sm:text-sm"
                    aria-label={`Status of ${t.title}`}
                    value={t.status}
                    disabled={savingTask === t.id}
                    onChange={(e) => changeStatus(t, e.target.value as TaskStatus)}
                  >
                    {TASK_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {TASK_STATUS_LABEL[s]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {taskError?.id === t.id && (
                <p role="alert" className="error-text">
                  {taskError.message}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    )}
  </section>
    </>
  );
}
