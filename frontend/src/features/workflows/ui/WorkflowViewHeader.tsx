"use client";

import { ArrowLeft, ArrowUpFromLine, Loader2, Plus, Trash2, WorkflowIcon } from "lucide-react";
import { Chip, PageHeader } from "@/components/ui";
import Link from "next/link";
import type { WorkflowViewModel } from "./use-workflow-view";

/**
 The workflow library header: page title, scope actions, counts banner, and status lines.
 */
export function WorkflowViewHeader({ panel }: { panel: WorkflowViewModel }) {
  const { workflows, message, error, pending, importRef, selected, startNew, handleImport, removeSelected, focus } = panel;
  return (
    <>
    <PageHeader
      eyebrow={focus ? (focus.scope === "project" ? "Project workflow" : "Workflow") : "Visual workflow"}
      title={focus && focus.scope === "project" && focus.projectName ? `${focus.projectName} · workflow` : "Workflow diagrams"}
      aside={
        focus ? (
          <div className="flex flex-wrap gap-2">
            {focus.projectId ? (
              <Link href={`/project/${focus.projectId}`} className="btn btn-outline btn-sm">
                <ArrowLeft size={15} aria-hidden="true" />
                Back to project
              </Link>
            ) : null}
            <Link href="/workflow" className="btn btn-outline btn-sm">
              <WorkflowIcon size={15} aria-hidden="true" />
              All workflows
            </Link>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary btn-sm" onClick={startNew}>
              <Plus size={15} aria-hidden="true" />
              New workflow
            </button>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => importRef.current?.click()} disabled={pending}>
              {pending ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <ArrowUpFromLine size={15} aria-hidden="true" />}
              Import JSON
            </button>
            <button type="button" className="btn btn-outline btn-sm" onClick={removeSelected} disabled={!selected || selected.id <= 0 || pending}>
              <Trash2 size={15} aria-hidden="true" />
              Delete
            </button>
            <input
              ref={importRef}
              type="file"
              accept="application/json,.json"
              className="sr-only"
              aria-label="Import a workflow JSON file"
              onChange={(event) => {
                void handleImport(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
          </div>
        )
      }
    >
      {focus ? (
        <>
          {focus.scope === "project"
            ? `The LangChain/DeepAgents delegation workflow configured when ${focus.projectName || "this project"} was created, shown on its own. `
            : "One saved workflow diagram, shown on its own. "}
          It uses the same node-based editor and interactive canvas as the full library; edits save to the same
          workflow record.
        </>
      ) : (
        <>
          Edit and inspect the orchestration diagrams behind RIMORA. The meeting supervisor and SDLC lifecycle are
          documented as they run today; the Priority-1 gated assistant and the UNIFIED DELEGATION GRAPH are newer multi-agent designs that fit the same
          LangGraph, roster and approval boundaries. Every diagram is stored in SQLite and can be exported or
          imported as a JSON file. This page documents flows — it never starts one.
        </>
      )}
    </PageHeader>

    <div className="mt-4 flex flex-wrap items-center gap-2 text-[12px]">
      <Chip tone="mint" dot>
        {focus
          ? focus.scope === "project"
            ? "Configured at project creation"
            : "1 workflow in scope"
          : `${workflows.length} saved diagrams`}
      </Chip>
      <Chip tone="lake">React Flow canvas</Chip>
      <Chip tone="plum">SQLite persisted</Chip>
      <Chip tone="neutral">JSON export / import</Chip>
    </div>

    {message && <p className="mt-4 rounded-xl bg-mint-50 px-3 py-2 text-[12px] text-mint-800" role="status">{message}</p>}
    {error && <p className="mt-4 rounded-xl bg-clay-50 px-3 py-2 text-[12px] font-medium text-clay-800" role="alert">{error}</p>}
    </>
  );
}
