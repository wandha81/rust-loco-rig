"use client";

import { Plus, ShieldCheck, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { setProjectRole } from "@/features/projects/server/actions";
import CreateProjectForm from "@/features/projects/ui/CreateProjectForm";
import {
  ACTING_ROLE_DESCRIPTION,
  ACTING_ROLE_LABEL,
  ACTING_ROLES,
  type ActingRole,
} from "@/features/projects";
import type { AgentRosterDTO } from "@/features/agents";
import type { WorkflowDTO } from "@/features/workflows";

/** Switches the board between the CTO and IT Management views. The cookie is set server-side. */
/** Shared operating-view switch logic: persist the view cookie server-side, then refresh so every surface re-reads it. */
export function useOperatingView(role: ActingRole) {
  const router = useRouter();
  const [busy, setBusy] = useState<ActingRole | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function change(next: ActingRole) {
    if (next === role) return;
    setBusy(next);
    setError(null);
    try {
      const res = await setProjectRole(next);
      if (!res.ok) setError(res.error);
      else router.refresh();
    } catch {
      setError("The view could not be changed. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  return { busy, error, change };
}

export function ProjectRoleBar({ role }: { role: ActingRole }) {
  const { busy, error, change } = useOperatingView(role);

  return (
    <section className="card p-4 sm:p-5" aria-labelledby="operating-view">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="operating-view" className="flex items-center gap-2 font-display text-lg font-bold">
            <ShieldCheck size={18} className="text-mint-800" aria-hidden="true" />
            Operating view
          </h2>
          <p className="mt-1 max-w-xl text-[13px] leading-relaxed text-ink-2">{ACTING_ROLE_DESCRIPTION[role]}</p>
        </div>
        <div role="group" aria-label="Operating view" className="flex rounded-xl bg-paper p-1 ring-1 ring-line ring-inset">
          {ACTING_ROLES.map((entry) => (
            <button
              key={entry}
              type="button"
              aria-pressed={role === entry}
              disabled={busy !== null}
              onClick={() => void change(entry)}
              className={`rounded-lg px-3 py-1.5 text-[12px] font-semibold transition-colors ${
                role === entry ? "bg-surface text-ink shadow-sm ring-1 ring-line" : "text-ink-3 hover:text-ink"
              }`}
            >
              {busy === entry ? "Switching…" : ACTING_ROLE_LABEL[entry]}
            </button>
          ))}
        </div>
      </div>
      {error && (
        <p role="alert" className="error-text">
          {error}
        </p>
      )}
    </section>
  );
}

/** Compact operating-view switch for the app shell sidebar: the same cookie, visible on every page. */
export function OperatingViewSwitch({ role }: { role: ActingRole }) {
  const { busy, error, change } = useOperatingView(role);
  return (
    <div>
      <span className="text-xs font-medium text-ink-3">Operating view</span>
      <div role="group" aria-label="Operating view" className="mt-1.5 flex rounded-xl bg-paper p-1 ring-1 ring-line ring-inset">
        {ACTING_ROLES.map((entry) => (
          <button
            key={entry}
            type="button"
            aria-pressed={role === entry}
            disabled={busy !== null}
            onClick={() => void change(entry)}
            className={`flex-1 rounded-lg px-3 py-1.5 text-[12px] font-semibold transition-colors ${
              role === entry ? "bg-surface text-ink shadow-sm ring-1 ring-line" : "text-ink-3 hover:text-ink"
            }`}
          >
            {busy === entry ? "Switching…" : ACTING_ROLE_LABEL[entry]}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="error-text mt-1">
          {error}
        </p>
      )}
    </div>
  );
}

/** Opens a project with all seven SDLC phases, on the shared create form. */
export function NewProjectForm({ role, agents, workflows }: { role: ActingRole; agents: AgentRosterDTO[]; workflows: WorkflowDTO[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  return (
    <section className="card p-4 sm:p-5" aria-labelledby="new-project">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="new-project" className="font-display text-lg font-bold">
            Portfolio actions
          </h2>
          <p className="mt-1 max-w-xl text-[13px] leading-relaxed text-ink-2">
            {role === "cto"
              ? "As CTO you may open or remove any project, including priority levels 1 and 2. The project starts with all seven SDLC phases."
              : "IT Management may open or remove priority level 3–5 projects, and any bug fix or patch. Staffing and phase status are yours to run."}
          </p>
        </div>
        <button type="button" className="btn btn-primary shrink-0" aria-expanded={open} aria-controls="new-project-form" onClick={() => setOpen((value) => !value)}>
          {open ? <X size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
          {open ? "Cancel" : "New project"}
        </button>
      </div>

      {open && (
        <div className="mt-4">
          <CreateProjectForm
            role={role}
            agents={agents}
            workflows={workflows}
            onCreated={() => {
              setOpen(false);
              router.refresh();
            }}
          />
        </div>
      )}
    </section>
  );
}
