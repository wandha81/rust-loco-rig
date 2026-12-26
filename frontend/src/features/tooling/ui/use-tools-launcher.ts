"use client";

import { useCallback, useState } from "react";
import { directArgumentsFromValues, type DirectToolDTO } from "../domain/direct-contract";
import { type Status, type RunResult } from "./tools-launcher-helpers";

export type ToolsLauncherModel = ReturnType<typeof useToolsLauncher>;

/**
 * ToolsLauncher state: open/selected tool, argument values, and the
 * direct run. Extracted verbatim (slice 4aw); JSX lives in
 * ToolsLauncherView.
 */
export function useToolsLauncher({ agentId }: { agentId: number }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<Status>("idle");
  const [tools, setTools] = useState<DirectToolDTO[]>([]);
  const [listNotice, setListNotice] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [selected, setSelected] = useState<DirectToolDTO | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<RunResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setStatus("loading");
    setListError(null);
    try {
      const res = await fetch(`/api/tools?agentId=${agentId}`, { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as { tools?: DirectToolDTO[]; notice?: string | null; error?: string };
      if (!res.ok) throw new Error(data.error || "The tool list could not be loaded.");
      setTools(data.tools ?? []);
      setListNotice(data.notice ?? null);
      setStatus("idle");
    } catch (err) {
      setStatus("error");
      setListError(err instanceof Error && err.message ? err.message : "The tool list could not be loaded.");
    }
  }, [agentId]);

  // The list is read from the click handler rather than an effect, so opening the menu never
  // triggers a cascading render.
  function toggle() {
    const next = !open;
    setOpen(next);
    if (next && status === "idle" && !tools.length && !listNotice) void load();
  }

  function choose(tool: DirectToolDTO) {
    setSelected(tool);
    setValues({});
    setResult(null);
    setError(null);
    setOpen(false);
  }

  function closeForm() {
    setSelected(null);
    setResult(null);
    setError(null);
  }

  async function run(event: { preventDefault: () => void }) {
    event.preventDefault();
    if (!selected || running) return;
    setRunning(true);
    setError(null);
    try {
      const res = await fetch("/api/tools", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          agentId,
          toolName: selected.name,
          toolVersion: selected.version,
          arguments: directArgumentsFromValues(selected.fields, values),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as RunResult & { error?: string };
      if (!res.ok) throw new Error(data.error || "The tool could not be run.");
      setResult({
        tool: data.tool,
        answer: data.answer,
        source: data.source,
        sourceLabel: data.sourceLabel,
        notice: data.notice ?? null,
        result: data.result ?? null,
      });
    } catch (err) {
      setResult(null);
      setError(err instanceof Error && err.message ? err.message : "The tool could not be run.");
    } finally {
      setRunning(false);
    }
  }

  const allowedCLevelTools = process.env.NEXT_PUBLIC_CLEVEL_TOOLS_ALLOWLIST?.split(",").map((tool) => tool.trim());
  const grouped = (allowedCLevelTools ? allowedCLevelTools : ["files", "database"] as const)
    .map((capability) => ({ capability, tools: tools.filter((tool) => tool.capability === capability) }))
    .filter((group) => group.tools.length > 0);

  return {
    open, setOpen, status, setStatus, tools, setTools, listNotice, setListNotice, listError,
    setListError, selected, setSelected, values, setValues, running, setRunning, result,
    setResult, error, setError, load, allowedCLevelTools, grouped, toggle, choose, closeForm,
    run, agentId,
  };
}
