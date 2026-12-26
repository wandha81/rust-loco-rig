"use client";

import { useState, useMemo, useRef, useTransition } from "react";
import { Save } from "lucide-react";
import { normalizeWorkflowImport, type WorkflowDTO } from "../domain/workflow-format";
import { deleteWorkflowDefinition, importWorkflowDefinition } from "@/features/workflows/server/actions";
import { sortWorkflows, makeDraftWorkflow, type WorkflowFocus } from "./workflow-view-helpers";

export interface WorkflowViewProps {
  initialWorkflows: WorkflowDTO[];
  /** When set, only this one workflow is shown — e.g. a project's delegation workflow. */
  focus?: WorkflowFocus | null;
}

export type WorkflowViewModel = ReturnType<typeof useWorkflowView>;

/**
 * WorkflowView state: the workflow library, selection/draft, grouping,
 * and import/delete actions. Extracted verbatim (slice 4aj).
 */
export function useWorkflowView({ initialWorkflows, focus = null }: WorkflowViewProps) {
  const [workflows, setWorkflows] = useState(initialWorkflows);
  const [selectedId, setSelectedId] = useState(initialWorkflows[0]?.id ?? 0);
  const [draft, setDraft] = useState<WorkflowDTO | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startImport] = useTransition();
  const importRef = useRef<HTMLInputElement | null>(null);

  const selected = draft ?? workflows.find((item) => item.id === selectedId) ?? null;

  const grouped = useMemo(() => {
    const map = new Map<string, WorkflowDTO[]>();
    if (draft) map.set("Draft", [draft]);
    for (const item of workflows) {
      const bucket = map.get(item.category) ?? [];
      bucket.push(item);
      map.set(item.category, bucket);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [workflows, draft]);

  const startNew = () => {
    setDraft(makeDraftWorkflow());
    setSelectedId(0);
    setMessage("New unsaved workflow. Save it to store it in the database.");
    setError(null);
  };

  const selectWorkflow = (item: WorkflowDTO) => {
    if (draft && item.id !== 0) setDraft(null);
    setSelectedId(item.id);
    setMessage(null);
    setError(null);
  };

  const handleSaved = (saved: WorkflowDTO) => {
    setDraft(null);
    setSelectedId(saved.id);
    setWorkflows((current) => sortWorkflows([...current.filter((item) => item.id !== saved.id && item.id !== 0), saved]));
    setMessage("Saved to the workspace database.");
    setError(null);
  };

  const handleImport = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 1_500_000) {
      setError("That file is too large. Export a workflow and import the JSON it produced.");
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      setError("That file is not valid JSON.");
      return;
    }
    const validated = normalizeWorkflowImport(parsed);
    if (!validated.ok) {
      setError(validated.error);
      return;
    }
    setError(null);
    setMessage(null);
    startImport(async () => {
      const result = await importWorkflowDefinition({ payload: parsed });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setDraft(null);
      setSelectedId(result.data.id);
      setWorkflows((current) => sortWorkflows([...current, result.data]));
      setMessage(`Imported “${result.data.name}”.`);
    });
  };

  const removeSelected = () => {
    const target = workflows.find((item) => item.id === selectedId);
    if (!target) return;
    if (!window.confirm(`Delete “${target.name}”? The saved diagram is removed from the database.`)) return;
    setError(null);
    setMessage(null);
    startImport(async () => {
      const result = await deleteWorkflowDefinition(target.id);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      const remaining = workflows.filter((item) => item.id !== target.id);
      setWorkflows(remaining);
      setSelectedId(remaining[0]?.id ?? 0);
      setDraft(null);
      setMessage("Workflow deleted.");
    });
  };

  return {
    workflows, setWorkflows, selectedId, setSelectedId, draft, setDraft, message, setMessage,
    error, setError, pending, startImport, importRef, selected, grouped, startNew,
    selectWorkflow, handleSaved, handleImport, removeSelected, focus,
  };
}
