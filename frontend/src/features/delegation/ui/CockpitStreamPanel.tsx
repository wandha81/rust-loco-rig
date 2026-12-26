"use client";

import { AlertTriangle, Check, Timer, X } from "lucide-react";
import { Chip, LocalTime } from "@/components/ui";
import { CockpitLifecycleGate } from "@/features/delegation/ui/CockpitLifecycleGate";
import { EVENT_ICON } from "./cockpit-stream";
import type { DelegationCockpitModel } from "./use-delegation-cockpit";

export function CockpitStreamPanel({ panel }: { panel: DelegationCockpitModel }) {
  const { decide, deciding, decisionError, inspectEvent, note, paused, run, setNote, stream } = panel;
  return (
    <>
      {/* Centre panel — live execution stream + HITL approval drawer */}
      <div className="flex min-w-0 flex-col gap-3">
        {paused && run && (
          <div
            className="rounded-2xl border-2 border-[#e2a03a] bg-[#fbefd6]/60 p-4"
            role="region"
            aria-label="Human-in-the-loop approval"
          >
            <div
              className="flex flex-wrap items-center justify-between gap-2 cursor-pointer"
              onClick={() =>
                inspectEvent(
                  stream.find((event) => event.kind === "interrupt") ?? {
                    id: "card",
                    kind: "interrupt",
                    title: "HITL gate",
                    tone: "sun",
                    payload: { runId: run.runId, status: run.status },
                  },
                )
              }
            >
              <p className="flex items-center gap-2 text-[13px] font-bold text-[#7a4e08]">
                <AlertTriangle size={15} className="animate-pulse text-[#d9604c]" aria-hidden="true" />
                HITL Gate · LangGraph interrupt()
              </p>
              <span className="font-mono text-[9px] text-[#7a4e08]">click to inspect state</span>
            </div>
            <p className="mt-1.5 text-[12px] leading-relaxed text-[#7a4e08]">
              The durable run is paused awaiting a human decision on the initial kickoff document.
              Approve to commit the planning report and staffing, or reject to request remediation.
            </p>
            <label className="mt-2 block">
              <span className="mb-1 block text-[11px] font-semibold text-[#7a4e08]">
                Reviewer Notes / Rationale (recorded in the audit trail)
              </span>
              <textarea
                className="field min-h-16 text-[12px]"
                value={note}
                maxLength={500}
                disabled={deciding}
                placeholder="e.g. Threat model and controls verified. Approved for delegated implementation."
                onChange={(event) => setNote(event.target.value)}
              />
            </label>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <button type="button" className="btn btn-primary btn-sm" disabled={deciding} onClick={() => decide("approved")}>
                <Check size={14} aria-hidden="true" />
                {deciding ? "Recording…" : "Approve kickoff (APPROVE)"}
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm text-clay-800"
                disabled={deciding}
                onClick={() => decide("rejected")}
              >
                <X size={14} aria-hidden="true" />
                Request remediation (REJECT)
              </button>
              <span className="ml-auto inline-flex items-center gap-1 text-[10px] text-[#7a4e08]">
                <Timer size={11} aria-hidden="true" />
                {run.approvalExpiresAt ? (
                  <>expires <LocalTime iso={run.approvalExpiresAt} mode="datetime" /></>
                ) : (
                  "no expiry recorded"
                )}
              </span>
            </div>
            {decisionError && (
              <p role="alert" className="mt-2 text-[11px] font-medium text-clay-800">
                {decisionError}
              </p>
            )}
          </div>
        )}

        {run && <CockpitLifecycleGate run={run} />}

        <div className="card min-h-0 flex-1 p-3 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-semibold text-ink-2">Live execution stream</p>
            <span className="font-mono text-[9px] text-ink-3">{stream.length} events</span>
          </div>
          <div className="thin-scroll mt-2 max-h-[560px] space-y-2 overflow-y-auto pr-1">
            {stream.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line-2 p-4 text-[12px] leading-relaxed text-ink-2">
                No delegation run has been recorded for this project yet. Runs are queued at project
                creation when <code className="rounded bg-paper px-1 font-mono">SDLC_PROJECT_DELEGATION_ENABLED=true</code>{" "}
                and processed by <code className="rounded bg-paper px-1 font-mono">npm run project:delegation-worker:watch</code>.
              </p>
            ) : (
              stream.map((event) => {
                const Icon = EVENT_ICON[event.kind];
                return (
                  <button
                    key={event.id}
                    type="button"
                    onClick={() => inspectEvent(event)}
                    className={`block w-full rounded-xl border px-3 py-2 text-left transition-colors ${
                      event.kind === "interrupt"
                        ? "border-[#e2a03a] bg-[#fbefd6]/50"
                        : "border-line bg-paper/60 hover:border-mint-300 hover:bg-mint-50"
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <span
                        className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full ${
                          event.tone === "clay"
                            ? "bg-clay-100 text-clay-800"
                            : event.tone === "mint"
                              ? "bg-mint-100 text-mint-800"
                              : event.tone === "sun"
                                ? "bg-sun-100 text-sun-800"
                                : event.tone === "plum"
                                  ? "bg-plum-100 text-plum-800"
                                  : event.tone === "lake"
                                    ? "bg-lake-100 text-lake-800"
                                    : "bg-paper text-ink-3"
                        }`}
                      >
                        <Icon size={11} aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-baseline gap-x-2 text-[12px] font-semibold text-ink">
                          {event.title}
                          {event.at ? (
                            <span className="font-mono text-[9px] font-normal text-ink-3">
                              {event.at.slice(11, 19) || event.at.slice(0, 10)}
                            </span>
                          ) : null}
                        </p>
                        {event.body ? <p className="mt-0.5 text-[11px] leading-relaxed text-ink-2">{event.body}</p> : null}
                        {event.meta ? <p className="mt-0.5 text-[10px] text-ink-3">{event.meta}</p> : null}
                      </div>
                      <span className="mt-0.5 shrink-0 font-mono text-[8px] text-ink-3">{event.kind}</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
          {run?.body ? (
            <details className="mt-3 rounded-xl border border-line bg-paper/60 px-3 py-2">
              <summary className="cursor-pointer text-[11px] font-semibold text-ink-2">
                Initial kickoff document ({run.body.length} chars · {run.documentSource === "model" ? run.sourceLabel || "model" : run.sourceLabel || "local"})
              </summary>
              <pre className="thin-scroll mt-2 max-h-72 overflow-auto rounded-lg bg-paper p-3 font-mono text-[11px] leading-5 whitespace-pre-wrap text-ink ring-1 ring-line">
                {run.body}
              </pre>
            </details>
          ) : null}
        </div>
      </div>
    </>
  );
}
