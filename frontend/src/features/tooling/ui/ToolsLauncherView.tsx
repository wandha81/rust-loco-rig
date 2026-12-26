"use client";

import { ChevronDown, Loader2, Play, Wrench, X } from "lucide-react";
import { Chip } from "@/components/ui";
import { DIRECT_CAPABILITY_LABEL, DIRECT_RISK_LABEL } from "../domain/direct-contract";
import { ToolField } from "./ToolsLauncherField";
import { RISK_TONE } from "./tools-launcher-helpers";
import type { ToolsLauncherModel } from "./use-tools-launcher";

/**
 * The tools launcher menu and run panel, destructuring the launcher
 * hook model so the body stays byte-identical (slice 4aw).
 */
export function ToolsLauncherView({ panel }: { panel: ToolsLauncherModel }) {
  const { open, status, tools, listNotice, listError, selected, values, setValues, running, result, error, load, grouped, toggle, choose, closeForm, run } = panel;
  return (
  <div className="space-y-2.5">
    <button
      type="button"
      className="btn btn-outline w-full"
      aria-haspopup="menu"
      aria-expanded={open}
      onClick={toggle}
    >
      <Wrench size={17} aria-hidden="true" />
      Tools
      <ChevronDown size={15} aria-hidden="true" className={`ml-auto text-ink-3 transition-transform ${open ? "rotate-180" : ""}`} />
    </button>

    {open && (
      <div
        role="menu"
        aria-label="Available tools"
        className="max-h-[20rem] overflow-y-auto rounded-2xl border border-line bg-surface p-2"
      >
        {status === "loading" && (
          <p className="flex items-center gap-2 px-2 py-3 text-sm text-ink-2">
            <Loader2 size={15} className="animate-spin" aria-hidden="true" />
            Reading the tool registry…
          </p>
        )}
        {status === "error" && (
          <div className="p-2">
            <p role="alert" className="text-[13px] font-medium text-clay-800">
              {listError}
            </p>
            <button type="button" className="btn btn-sm btn-outline mt-2" onClick={() => void load()}>
              Try again
            </button>
          </div>
        )}
        {status === "idle" && !tools.length && (
          <p className="px-2 py-3 text-[13px] leading-relaxed text-ink-2">{listNotice ?? "No tool is available right now."}</p>
        )}
        {grouped.map((group) => (
          <div key={group.capability} className="mb-1 last:mb-0">
            <p className="eyebrow px-2 py-1.5">{DIRECT_CAPABILITY_LABEL[group.capability] ?? group.capability}</p>
            <ul>
              {group.tools.map((tool) => (
                <li key={tool.name}>
                  <button
                    type="button"
                    role="menuitem"
                    className="w-full rounded-xl px-2 py-2 text-left hover:bg-paper"
                    onClick={() => choose(tool)}
                  >
                    <span className="flex items-center gap-2">
                      <span className="font-mono text-[12px] font-semibold text-ink">{tool.name}</span>
                      <Chip tone={RISK_TONE[tool.risk]}>{DIRECT_RISK_LABEL[tool.risk]}</Chip>
                    </span>
                    <span className="mt-0.5 block text-[12px] leading-snug text-ink-2">{tool.description}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <p className="mt-1 border-t border-line px-2 pt-2 text-[11px] leading-relaxed text-ink-3">
          A tool chosen here runs immediately — the approval queue is skipped because you chose it. Every run is still
          recorded in the tool request trail.
        </p>
      </div>
    )}

    {selected && (
      <form className="space-y-3 rounded-2xl border border-line bg-paper p-3.5" onSubmit={run}>
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-[13px] font-semibold">{selected.name}</span>
              <span className="text-[11px] text-ink-3">v{selected.version}</span>
              <Chip tone={RISK_TONE[selected.risk]}>{DIRECT_RISK_LABEL[selected.risk]}</Chip>
            </p>
            <p className="mt-1 text-[13px] leading-relaxed text-ink-2">{selected.description}</p>
          </div>
          <button
            type="button"
            className="grid size-8 shrink-0 place-items-center rounded-lg text-ink-2 hover:bg-surface hover:text-ink"
            aria-label="Close the tool form"
            onClick={closeForm}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        {selected.fields.map((field) => (
          <ToolField
            key={field.name}
            field={field}
            value={values[field.name] ?? ""}
            onChange={(value) => setValues((current) => ({ ...current, [field.name]: value }))}
          />
        ))}

        <button type="submit" className="btn btn-primary w-full" disabled={running}>
          {running ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
          {running ? "Running…" : `Run ${selected.name}`}
        </button>

        {error && (
          <p role="alert" className="rounded-lg bg-clay-100 px-3 py-2 text-[13px] font-medium text-clay-800">
            {error}
          </p>
        )}
      </form>
    )}

    {result && (
      <div className="space-y-2 rounded-2xl border border-line bg-paper p-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <Chip tone={result.tool.status === "succeeded" ? "mint" : "clay"} dot>
            {result.tool.status.replace(/_/g, " ")}
          </Chip>
          <span className="font-mono text-[12px] font-semibold">{result.tool.name}</span>
          {result.tool.requestId && <span className="font-mono text-[11px] text-ink-3">{result.tool.requestId}</span>}
        </div>
        <p className="text-[15px] leading-relaxed whitespace-pre-wrap">{result.answer}</p>
        <p className="text-[11px] font-medium text-ink-3">
          {result.source === "model" ? `Answered by ${result.sourceLabel}` : "Answered by the workspace, from the tool result"}
        </p>
        {result.notice && (
          <p className="rounded-lg bg-sun-100 px-3 py-2 text-[13px] font-medium text-sun-800">{result.notice}</p>
        )}
        {result.result && (
          <details className="rounded-lg bg-surface px-3 py-2 ring-1 ring-line">
            <summary className="cursor-pointer text-[12px] font-semibold text-ink-2">
              Tool result{result.result.truncated ? " (cut at 20,000 characters)" : ""}
            </summary>
            <pre className="mt-2 max-h-64 overflow-auto font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-ink-2">
              {result.result.text}
            </pre>
          </details>
        )}
      </div>
    )}
  </div>
  );
}
