"use client";

import { PROVIDERS, PROVIDER_LABEL, type Provider } from "@/shared/model";
import { AI_CALL_STATES, AI_CALL_STATUS_LABEL, AI_CALL_STATUSES, AI_CALL_WORKFLOW_LABEL, AI_CALL_WORKFLOWS, type AiCallFilters } from "@/features/telemetry/ui/ai-call-vocab";
import type { AgentRosterDTO } from "@/features/agents";

/**
 The AI Calls filter bar: draft filter controls submitted as URL params.
 */
/* ---------- filter bar ---------- */

export function FilterBar({ filters, agents }: { filters: AiCallFilters; agents: AgentRosterDTO[] }) {
  const sortedAgents = [...agents].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <form method="get" action="/ai-calls" className="card mt-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
      <div>
        <label htmlFor="ai-from" className="label">
          From
        </label>
        <input id="ai-from" type="date" name="from" defaultValue={filters.from} className="field" />
      </div>
      <div>
        <label htmlFor="ai-to" className="label">
          To
        </label>
        <input id="ai-to" type="date" name="to" defaultValue={filters.to} className="field" />
      </div>
      <div>
        <label htmlFor="ai-provider" className="label">
          Provider
        </label>
        <select id="ai-provider" name="provider" defaultValue={filters.provider} className="field">
          <option value="all">Every provider</option>
          {PROVIDERS.map((provider) => (
            <option key={provider} value={provider}>
              {PROVIDER_LABEL[provider]}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="ai-model" className="label">
          Model contains
        </label>
        <input
          id="ai-model"
          type="search"
          name="model"
          defaultValue={filters.modelId}
          placeholder="e.g. claude"
          className="field"
          maxLength={120}
        />
      </div>
      <div>
        <label htmlFor="ai-workflow" className="label">
          Workflow
        </label>
        <select id="ai-workflow" name="workflow" defaultValue={filters.workflow} className="field">
          <option value="all">Every workflow</option>
          {AI_CALL_WORKFLOWS.map((workflow) => (
            <option key={workflow} value={workflow}>
              {AI_CALL_WORKFLOW_LABEL[workflow]}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="ai-actor" className="label">
          Bot
        </label>
        <select id="ai-actor" name="actor" defaultValue={filters.actorId === null ? "" : String(filters.actorId)} className="field">
          <option value="">Every bot</option>
          {sortedAgents.map((agent) => (
            <option key={agent.id} value={agent.id}>
              {agent.name} — {agent.title}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="ai-status" className="label">
          Status
        </label>
        <select id="ai-status" name="status" defaultValue={filters.status} className="field">
          <option value="all">Every status</option>
          {AI_CALL_STATUSES.map((status) => (
            <option key={status} value={status}>
              {AI_CALL_STATUS_LABEL[status]}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="ai-trace" className="label">
          Trace id
        </label>
        <input
          id="ai-trace"
          type="search"
          name="traceId"
          defaultValue={filters.traceId}
          placeholder="from a waterfall link"
          className="field"
          maxLength={200}
        />
      </div>
      <div>
        <label htmlFor="ai-run" className="label">
          Run id
        </label>
        <input
          id="ai-run"
          type="search"
          name="runId"
          defaultValue={filters.runId}
          placeholder="server run id"
          className="field"
          maxLength={200}
        />
      </div>
      <div>
        <label htmlFor="ai-archived" className="label">
          Archived
        </label>
        <div className="flex gap-1.5">
          <select id="ai-archived" name="archived" defaultValue={filters.archived} className="field">
            {AI_CALL_STATES.map((state) => (
              <option key={state} value={state}>
                {state === "active" ? "Active only" : state === "archived" ? "Archived only" : "Active and archived"}
              </option>
            ))}
          </select>
          <button type="submit" className="btn btn-sm btn-primary shrink-0">
            Filter
          </button>
        </div>
      </div>
    </form>
  );
}
