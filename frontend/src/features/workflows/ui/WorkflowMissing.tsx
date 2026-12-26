"use client";

import { ArrowLeft, WorkflowIcon } from "lucide-react";
import { PageHeader } from "@/components/ui";
import Link from "next/link";
import type { WorkflowViewModel } from "./use-workflow-view";

/**
 The scoped-workflow not-found state shown when a focus names no stored definition.
 */
export function WorkflowMissing({ panel }: { panel: WorkflowViewModel }) {
  const { focus } = panel;
  if (!focus) return null;
  return (
  <div className="mx-auto w-full max-w-[1480px] px-4 py-8 sm:px-8 lg:py-12">
    <PageHeader eyebrow={focus.scope === "project" ? "Project workflow" : "Workflow"} title="Workflow not found">
      No workflow diagram matches this request. The definition may have been deleted since the project was
      created; the full library is still on the workflow page.
    </PageHeader>
    <div className="mt-4 flex flex-wrap gap-2">
      {focus.projectId ? (
        <Link href={`/project/${focus.projectId}`} className="btn btn-outline btn-sm">
          <ArrowLeft size={15} aria-hidden="true" />
          Back to project
        </Link>
      ) : null}
      <Link href="/workflow" className="btn btn-primary btn-sm">
        <WorkflowIcon size={15} aria-hidden="true" />
        All workflows
      </Link>
    </div>
  </div>
  );
}
