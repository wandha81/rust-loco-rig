"use client";

import { PRIORITY_LEVELS, PROJECT_KINDS, PROJECT_KIND_HINT, PROJECT_KIND_LABEL } from "@/features/projects";
import { type ProjectKind } from "../domain/project-policy";
import type { CreateProjectFormModel } from "./use-create-project-form";

/**
 The schedule and classification fields: dates, priority, workflow, and management style.
 */
export function CreateProjectSchedule({ panel }: { panel: CreateProjectFormModel }) {
  const { busy, fields, form, people, set, changePriority, role, workflows } = panel;
  return (
    <>
  <div className="grid gap-3 sm:grid-cols-2">
    <label>
      <span className="mb-1 block text-[12px] font-medium text-ink-2">Kind</span>
      <select className="field" value={form.kind} disabled={busy} onChange={(event) => set("kind", event.target.value as ProjectKind)}>
        {PROJECT_KINDS.map((entry) => (
          <option key={entry} value={entry}>
            {PROJECT_KIND_LABEL[entry]}
          </option>
        ))}
      </select>
      <span className="mt-1 block text-[11px] leading-relaxed text-ink-3">{PROJECT_KIND_HINT[form.kind]}</span>
    </label>
    <label>
      <span className="mb-1 block text-[12px] font-medium text-ink-2">Priority level</span>
      <select
        className="field"
        value={form.priorityLevel}
        disabled={busy}
        onChange={(event) => changePriority(Number(event.target.value))}
      >
        {PRIORITY_LEVELS.map((entry) => (
          <option
            key={entry.level}
            value={entry.level}
            disabled={role !== "cto" && form.kind !== "bugfix" && entry.level <= 2}
          >
            {entry.label}
          </option>
        ))}
      </select>
      <span className="mt-1 block text-[11px] leading-relaxed text-ink-3">
        {PRIORITY_LEVELS.find((entry) => entry.level === form.priorityLevel)?.hint}
      </span>
    </label>
  </div>

  <div className="grid gap-3 sm:grid-cols-3">
    <label>
      <span className="mb-1 block text-[12px] font-medium text-ink-2">Start date</span>
      <input type="date" className="field" value={form.startDate} disabled={busy} onChange={(event) => set("startDate", event.target.value)} />
      {fields.startDate && <span className="mt-1 block text-[12px] text-clay-800">{fields.startDate}</span>}
    </label>
    <label>
      <span className="mb-1 block text-[12px] font-medium text-ink-2">Deadline</span>
      <input type="date" className="field" value={form.dueDate} disabled={busy} onChange={(event) => set("dueDate", event.target.value)} />
      {fields.dueDate && <span className="mt-1 block text-[12px] text-clay-800">{fields.dueDate}</span>}
    </label>
    <label>
      <span className="mb-1 block text-[12px] font-medium text-ink-2">Daily stand-up</span>
      <input type="time" className="field" value={form.standup} disabled={busy} onChange={(event) => set("standup", event.target.value)} />
      {fields.standupMin && <span className="mt-1 block text-[12px] text-clay-800">{fields.standupMin}</span>}
    </label>
  </div>

  <label>
    <span className="mb-1 block text-[12px] font-medium text-ink-2">Lead (optional)</span>
    <select className="field" value={form.leadId} disabled={busy} onChange={(event) => set("leadId", event.target.value)}>
      <option value="">Assign later</option>
      {people.map((agent) => (
        <option key={agent.id} value={String(agent.id)}>
          {agent.name} · {agent.title}
        </option>
      ))}
    </select>
    {fields.leadId && <span className="mt-1 block text-[12px] text-clay-800">{fields.leadId}</span>}
  </label>

  <label>
    <span className="mb-1 block text-[12px] font-medium text-ink-2">Delivery mode</span>
    <select className="field" value={form.deliveryMode} disabled={busy}
      onChange={(event) => set("deliveryMode", event.target.value as typeof form.deliveryMode)}>
      <option value="NEW">New project</option><option value="ENHANCEMENT">Enhancement</option><option value="BUG_FIX">Bug fix</option>
    </select>
    <span className="mt-1 block text-[11px] leading-relaxed text-ink-3">Selects the code-owned governance route; it does not enable implementation or external integrations.</span>
  </label>
  <label>
    <span className="mb-1 block text-[12px] font-medium text-ink-2">Delegation workflow (optional)</span>
    <select
      className="field"
      value={form.delegationWorkflowId}
      disabled={busy}
      onChange={(event) => set("delegationWorkflowId", event.target.value)}
    >
      <option value="">Automatic default — SDLC flow (or the gated assistant at Level 1)</option>
      {workflows.map((workflow) => (
        <option key={workflow.id} value={String(workflow.id)}>
          {workflow.name} · {workflow.category}
        </option>
      ))}
    </select>
    <span className="mt-1 block text-[11px] leading-relaxed text-ink-3">
      Used when durable project delegation is enabled: agent nodes in this workflow become delegated steps.
      Priority level 1 (critical) defaults to the full gated multi-agent IT project assistant; other
      priorities default to the SDLC flow. Selecting UNIFIED DELEGATION GRAPH (ADR-0030) instead runs the lifecycle of this project on the unified StateGraph — a per-project opt-in (UNIFIED_DELEGATION_GRAPH_ENABLED=true enables it everywhere). The choice is kept on the project and viewable as an
      interactive diagram on its project page.
    </span>
    {fields.delegationWorkflowId && <span className="mt-1 block text-[12px] text-clay-800">{fields.delegationWorkflowId}</span>}
  </label>
    </>
  );
}
