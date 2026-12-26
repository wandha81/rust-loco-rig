"use client";

import { ArrowUpRight, GitBranch, Play, Workflow as WorkflowIcon } from "lucide-react";
import Link from "next/link";
import { Chip } from "@/components/ui";
import { PROJECT_KIND_LABEL, priorityLevelLabel } from "@/features/projects";
import { RUN_STATUS_META } from "./cockpit-flow";
import type { DelegationCockpitModel } from "./use-delegation-cockpit";

export function CockpitHeader({ panel }: { panel: DelegationCockpitModel }) {
  const { deciding, doneSteps, playRun, playing, project, run, style, workflow } = panel;
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line bg-paper px-5 py-3.5">
      <div className="min-w-0">
        <h2 id="delegation-cockpit" className="flex items-center gap-2 font-display text-lg font-bold">
          <GitBranch size={17} className="text-mint-700" aria-hidden="true" />
          LangGraph execution cockpit
        </h2>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-ink-3">
          <span className="font-mono font-semibold text-ink-2">{project.code}</span>
          <span aria-hidden="true">·</span>
          <span>{PROJECT_KIND_LABEL[project.kind]} · {priorityLevelLabel(project.priorityLevel)}</span>
          <span aria-hidden="true">·</span>
          <span>{style.short}</span>
          <span aria-hidden="true">·</span>
          <span>{doneSteps} workflow {doneSteps === 1 ? "step" : "steps"} recorded</span>
          {run ? (
            <Chip tone={RUN_STATUS_META[run.status].tone} dot={RUN_STATUS_META[run.status].dot}>
              {RUN_STATUS_META[run.status].label}
            </Chip>
          ) : (
            <Chip tone="neutral">No delegation run</Chip>
          )}
          {workflow ? <span className="truncate">· {workflow.name}</span> : null}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {run && (run.status === "queued" || run.status === "running") && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={playing || deciding}
            onClick={playRun}
            title="Run the delegation now — the CTO and lead bot work through the steps with real model calls and stop at the human approval gate"
          >
            <Play size={14} aria-hidden="true" />
            {playing ? "Running the delegation…" : run.status === "queued" ? "Play run" : "Continue run"}
          </button>
        )}
        {workflow && (
          <Link href={`/workflow?project=${project.id}`} className="btn btn-outline btn-sm">
            <WorkflowIcon size={14} aria-hidden="true" />
            Full editor
            <ArrowUpRight size={12} aria-hidden="true" />
          </Link>
        )}
        {run && (
          <Link href="/delegations" className="btn btn-ghost btn-sm">
            Delegation run
            <ArrowUpRight size={12} aria-hidden="true" />
          </Link>
        )}
      </div>
    </header>
  );
}
