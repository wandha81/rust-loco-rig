"use client";

import { useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { deleteContext, saveContext, saveSharedContext } from "@/features/knowledge/server/actions";
import { composeSharedContext } from "../application/contexts";
import { visibleContexts } from "../domain/context";
import { rankLabel, type Rank } from "@/shared/rank";;
import { type MeetingDTO } from "@/features/meetings";
import { type ContextDocumentDTO } from "../domain/knowledge-dto";
import { type ContextConsoleWorkspaceProps } from "./context-console-props";
import { type Draft, emptyDraft } from "./contexts-helpers";

export interface ContextsConsoleProps {
  workspace: ContextConsoleWorkspaceProps;
  meetings: MeetingDTO[];
}

export type ContextsConsoleModel = ReturnType<typeof useContextsConsole>;

/**
 * ContextsConsole state: shared-context composition controls, the
 * rank-scoped document draft/editor, and save/delete actions.
 * Extracted verbatim (slice 4am); JSX lives in the console sections.
 */
export function useContextsConsole({ workspace, meetings }: ContextsConsoleProps) {
  const router = useRouter();
  const { contexts, projects, agents, departments, sharedContext } = workspace;

  const [notes, setNotes] = useState(sharedContext.notes);
  const [includeProjects, setIncludeProjects] = useState(sharedContext.includeProjects);
  const [includeActivity, setIncludeActivity] = useState(sharedContext.includeActivity);
  const [includeMeetings, setIncludeMeetings] = useState(sharedContext.includeMeetings);
  const [sharedBusy, setSharedBusy] = useState(false);
  const [sharedMessage, setSharedMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const [viewer, setViewer] = useState<Rank>("staff");
  const [showPreview, setShowPreview] = useState(true);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  // Recomposed on every keystroke, from exactly the data the bots would get.
  const preview = useMemo(
    () =>
      composeSharedContext({
        shared: { notes, includeProjects, includeActivity, includeMeetings, updatedAt: sharedContext.updatedAt },
        projects,
        agents,
        departments,
        meetings,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [notes, includeProjects, includeActivity, includeMeetings, projects, agents, departments, meetings],
  );

  const visible = useMemo(() => visibleContexts(contexts, viewer), [contexts, viewer]);
  const hidden = contexts.length - visible.length;
  const dirty =
    notes !== sharedContext.notes ||
    includeProjects !== sharedContext.includeProjects ||
    includeActivity !== sharedContext.includeActivity ||
    includeMeetings !== sharedContext.includeMeetings;

  async function saveShared() {
    if (sharedBusy) return;
    setSharedBusy(true);
    setSharedMessage(null);
    try {
      const result = await saveSharedContext({ notes, includeProjects, includeActivity, includeMeetings });
      setSharedMessage(
        result.ok
          ? { tone: "ok", text: "Shared context saved. Every bot picks it up on its next call." }
          : { tone: "error", text: result.error },
      );
      if (result.ok) router.refresh();
    } catch {
      setSharedMessage({ tone: "error", text: "The shared context could not be saved. Check your connection and try again." });
    } finally {
      setSharedBusy(false);
    }
  }

  async function submitDraft() {
    if (busy) return;
    setBusy(true);
    setFields({});
    setMessage(null);
    try {
      const result = await saveContext({ ...draft, id: editingId });
      if (result.ok) {
        setMessage({
          tone: "ok",
          text: editingId ? `${draft.title} is updated.` : `${draft.title} is saved for ${rankLabel(draft.audience)} and above.`,
        });
        setEditingId(null);
        setCreating(false);
        setDraft(emptyDraft);
        router.refresh();
      } else {
        setFields(result.fields ?? {});
        setMessage({ tone: "error", text: result.error });
      }
    } catch {
      setMessage({ tone: "error", text: "The context could not be saved. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  async function remove(context: ContextDocumentDTO) {
    if (busy) return;
    if (!window.confirm(`Delete “${context.title}”? Bots will no longer receive it.`)) return;
    setBusy(true);
    setMessage(null);
    try {
      const result = await deleteContext(context.id);
      if (result.ok) {
        if (editingId === context.id) setEditingId(null);
        setMessage({ tone: "ok", text: `${context.title} is deleted.` });
        router.refresh();
      } else {
        setMessage({ tone: "error", text: result.error });
      }
    } catch {
      setMessage({ tone: "error", text: "The context could not be deleted. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  function startEdit(context: ContextDocumentDTO) {
    setEditingId(context.id);
    setDraft({ title: context.title, body: context.body, audience: context.audience });
    setCreating(true);
    setFields({});
  }

  async function copy(markdown: string) {
    try {
      await navigator.clipboard.writeText(markdown);
      setSharedMessage({ tone: "ok", text: "Markdown copied to the clipboard." });
    } catch {
      setSharedMessage({ tone: "error", text: "The clipboard is unavailable in this browser." });
    }
  }

  function download(markdown: string) {
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "rimora-shared-context.md";
    link.click();
    URL.revokeObjectURL(url);
  }

  return {
    notes, setNotes, includeProjects, setIncludeProjects, includeActivity, setIncludeActivity,
    includeMeetings, setIncludeMeetings, sharedBusy, setSharedBusy, sharedMessage,
    setSharedMessage, viewer, setViewer, showPreview, setShowPreview, creating, setCreating,
    draft, setDraft, editingId, setEditingId, busy, setBusy, fields, setFields, message,
    setMessage, contexts, projects, agents, departments, sharedContext, router, preview,
    visible, hidden, dirty, startEdit, download, workspace, meetings,
    copy, remove, saveShared, submitDraft,
  };
}
