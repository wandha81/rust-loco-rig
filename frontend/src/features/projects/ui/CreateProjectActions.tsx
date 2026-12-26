"use client";

import Link from "next/link";
import { Chip } from "@/components/ui";
import type { CreateProjectFormModel } from "./use-create-project-form";

import { Fragment } from "react";

/**
 The form actions: error line, cancel link, and submit button.
 */
export function CreateProjectActions({ panel }: { panel: CreateProjectFormModel }) {
  const { busy, error, rule, submit, role, submitLabel, cancelHref } = panel;
  return (
  <Fragment>
  <div className="flex flex-wrap items-center gap-3 pt-1">
    <button type="submit" className="btn btn-dark" disabled={busy || !rule.ok}>
      {busy ? "Opening…" : submitLabel}
    </button>
    {cancelHref && (
      <Link href={cancelHref} className="btn btn-ghost">
        Cancel
      </Link>
    )}
    {rule.ok ? (
      <Chip tone="mint" dot>
        Allowed in this view
      </Chip>
    ) : (
      <p role="status" className="text-[12px] font-medium text-clay-800">
        {rule.error}
      </p>
    )}
  </div>
  {error && (
    <p role="alert" className="error-text">
      {error}
    </p>
  )}
  </Fragment>
  );
}
