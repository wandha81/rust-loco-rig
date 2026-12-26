"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createProject } from "@/features/projects/server/actions";
import { canManageProject, staffableAgents, type ActingRole } from "@/features/projects";
import { MANAGEMENT_STYLE_META } from "@/features/projects";;
import { resolveLeadByName, timeToMinutes, type ProjectCreateInitial } from "../domain/creation";
import { type AgentRosterDTO } from "@/features/agents";
import { type WorkflowDTO } from "@/features/workflows";
import { PROJECT_DELEGATION_PRIORITY1_WORKFLOW_SLUG } from "@/features/workflows";
import { initialForm } from "./create-project-form-helpers";

export interface CreateProjectFormProps {
  role: ActingRole;
  agents: AgentRosterDTO[];
  workflows: WorkflowDTO[];
  initial?: ProjectCreateInitial;
  formId?: string;
  submitLabel?: string;
  /** Renders a cancel control next to the submit button (the /project/new hand-off page). */
  cancelHref?: string;
  onCreated?: (projectId: number) => void;
}

export type CreateProjectFormModel = ReturnType<typeof useCreateProjectForm>;

/**
 * CreateProjectForm state: seeded form values, field errors, and the
 * create submission. Extracted verbatim (slice 4ay); JSX lives in the
 * form sections.
 */
export function useCreateProjectForm({ role, agents, workflows, initial, formId = "new-project-form", submitLabel = "Open project", cancelHref, onCreated }: CreateProjectFormProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const people = useMemo(() => staffableAgents(agents), [agents]);
  const leadIds = useMemo(() => new Set(people.map((agent) => agent.id)), [people]);
  const [form, setForm] = useState(() => {
    const seeded = initialForm(role, initial, leadIds);
    // A lead display name resolves to a roster id (exact match first, then substring).
    if (!seeded.leadId && initial?.lead) {
      const match = resolveLeadByName(people, initial.lead);
      if (match) seeded.leadId = String(match.id);
    }
    return seeded;
  });
  const style = MANAGEMENT_STYLE_META[form.managementStyle];
  const rule = canManageProject(role, { priorityLevel: form.priorityLevel, kind: form.kind });
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((current) => ({ ...current, [key]: value }));
  // Priority level 1 (critical) defaults to the full gated multi-agent IT project assistant.
  // The default is shown as an explicit selection; an explicit choice by the operator wins.
  const priorityOneWorkflowId = workflows.find(
    (workflow) => workflow.slug === PROJECT_DELEGATION_PRIORITY1_WORKFLOW_SLUG,
  )?.id;
  function changePriority(level: number) {
    const p1Id = priorityOneWorkflowId ? String(priorityOneWorkflowId) : "";
    const current = form.delegationWorkflowId;
    if (p1Id && level === 1 && (current === "" || current === p1Id)) {
      set("priorityLevel", level);
      set("delegationWorkflowId", p1Id);
      return;
    }
    if (p1Id && level !== 1 && current === p1Id) {
      set("priorityLevel", level);
      set("delegationWorkflowId", "");
      return;
    }
    set("priorityLevel", level);
  }
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setFields({});
    try {
      const res = await createProject({
        code: form.code,
        name: form.name,
        summary: form.summary,
        priorityLevel: form.priorityLevel,
        kind: form.kind,
        managementStyle: form.managementStyle,
        startDate: form.startDate,
        dueDate: form.dueDate,
        standupMin: timeToMinutes(form.standup),
        leadId: form.leadId ? Number(form.leadId) : null,
        delegationWorkflowId: form.delegationWorkflowId ? Number(form.delegationWorkflowId) : null,
        deliveryMode: form.deliveryMode,
      });
      if (!res.ok) {
        setError(res.error);
        setFields(res.fields ?? {});
      } else if (onCreated) {
        onCreated(res.data.id);
      } else {
        router.refresh();
      }
    } catch {
      setError("The project could not be created. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return {
    busy, setBusy, error, setError, fields, setFields, form, setForm, router, people, leadIds,
    style, rule, set, priorityOneWorkflowId, changePriority, submit, role, agents, workflows,
    initial, formId, submitLabel, cancelHref, onCreated,
  };
}
