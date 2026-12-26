"use client";

import { Activity, FileText, Timer, Wrench } from "lucide-react";
import Link from "next/link";
import { Chip, LocalTime } from "@/components/ui";
import { JsonBlock } from "./cockpit-json";
import { TraceViewer } from "@/features/telemetry/ui/TraceViewer";
import { PROJECT_KIND_LABEL, priorityLevelLabel } from "@/features/projects";
import type { DelegationCockpitModel } from "./use-delegation-cockpit";

export function CockpitStateTab({ panel }: { panel: DelegationCockpitModel }) {
  const { artifacts, checkpoints, cockpit, otelCostByPhase, otelSpans, project, run, setSelection, state, style, tools, traces, workflow } = panel;
  return (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2 text-[10px]">
            <div className="rounded-lg bg-paper px-2 py-1.5 ring-1 ring-line">
              <p className="font-semibold text-ink-3">Change type &amp; risk</p>
              <p className="mt-0.5 font-semibold text-ink">{PROJECT_KIND_LABEL[project.kind]} · {priorityLevelLabel(project.priorityLevel)}</p>
            </div>
            <div className="rounded-lg bg-paper px-2 py-1.5 ring-1 ring-line">
              <p className="font-semibold text-ink-3">Routing mode</p>
              <p className="mt-0.5 font-semibold text-ink">{style.name}</p>
            </div>
            <div className="rounded-lg bg-paper px-2 py-1.5 ring-1 ring-line">
              <p className="font-semibold text-ink-3">Approvals</p>
              <p className="mt-0.5 font-semibold text-ink">
                {run?.status === "approved" ? "1 signed" : run?.status === "rejected" ? "1 rejected" : run ? "0 signed" : "—"}
              </p>
            </div>
            <div className="rounded-lg bg-paper px-2 py-1.5 ring-1 ring-line">
              <p className="font-semibold text-ink-3">Provider calls</p>
              <p className="mt-0.5 font-semibold text-ink">{traces.length} spans</p>
            </div>
          </div>

          <JsonBlock label="Live SdlcGraphState JSON" value={state} />

          <div>
            <p className="flex items-center gap-1.5 text-[10px] font-semibold tracking-wide text-ink-3 uppercase">
              <Timer size={11} aria-hidden="true" />
              MemorySaver time-travel checkpoints
              <span className="ml-auto font-mono text-[9px]">{checkpoints.length} saved</span>
            </p>
            {checkpoints.length === 0 ? (
              <p className="mt-1.5 rounded-lg border border-dashed border-line-2 px-2.5 py-2 text-[10px] text-ink-3">
                No checkpoints recorded{run ? " for this thread yet" : " — no delegation run"}.
              </p>
            ) : (
              <ul className="mt-1.5 space-y-1">
                {checkpoints.map((checkpoint, index) => (
                  <li key={checkpoint.checkpointId}>
                    <details className="rounded-lg border border-line bg-paper px-2 py-1.5">
                      <summary className="flex cursor-pointer flex-wrap items-baseline gap-x-2 text-[10px]">
                        <span className="font-mono font-semibold text-ink">
                          ckpt_{String(index).padStart(3, "0")}
                        </span>
                        <span className="text-ink-2">
                          {checkpoint.step !== null ? `step ${checkpoint.step}` : checkpoint.type}
                          {checkpoint.source ? ` · ${checkpoint.source}` : ""}
                        </span>
                        <span className="ml-auto font-mono text-ink-3">
                          {checkpoint.createdAt.slice(11, 19) || checkpoint.createdAt.slice(0, 10)}
                        </span>
                      </summary>
                      <div className="mt-1.5">
                        <JsonBlock
                          value={{
                            checkpointId: checkpoint.checkpointId,
                            parentCheckpointId: checkpoint.parentCheckpointId,
                            type: checkpoint.type,
                            step: checkpoint.step,
                            source: checkpoint.source,
                            createdAt: checkpoint.createdAt,
                          }}
                        />
                      </div>
                    </details>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <p className="flex items-center gap-1.5 text-[10px] font-semibold tracking-wide text-ink-3 uppercase">
              <Wrench size={11} aria-hidden="true" />
              Tool harness calls
              <span className="ml-auto font-mono text-[9px]">{tools.length}</span>
            </p>
            {tools.length === 0 ? (
              <p className="mt-1.5 rounded-lg border border-dashed border-line-2 px-2.5 py-2 text-[10px] text-ink-3">
                No controlled tool calls recorded for this run.
              </p>
            ) : (
              <ul className="mt-1.5 space-y-1">
                {tools.map((tool) => (
                  <li key={tool.requestId}>
                    <button
                      type="button"
                      onClick={() => setSelection({ label: `tool · ${tool.toolName}`, payload: { ...tool } })}
                      className="flex w-full flex-wrap items-baseline gap-x-2 rounded-lg border border-line bg-paper px-2 py-1.5 text-left text-[10px] hover:border-mint-300"
                    >
                      <span className="font-mono font-semibold text-ink">{tool.toolName}</span>
                      <span className="text-ink-3">{tool.principalName}</span>
                      <span className={`ml-auto font-semibold ${tool.errorCategory ? "text-clay-800" : "text-mint-800"}`}>
                        {tool.status}
                      </span>
                      <span className="font-mono text-ink-3">{tool.createdAt.slice(11, 19) || tool.createdAt.slice(0, 10)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
  );
}

export function CockpitVfsTab({ panel }: { panel: DelegationCockpitModel }) {
  const { artifacts, setSelection } = panel;
  return (
        <div>
          <p className="flex items-center gap-1.5 text-[10px] font-semibold tracking-wide text-ink-3 uppercase">
            <FileText size={11} aria-hidden="true" />
            Virtual filesystem &amp; artifacts
            <span className="ml-auto font-mono text-[9px]">{artifacts.length} files</span>
          </p>
          {artifacts.length === 0 ? (
            <p className="mt-2 rounded-lg border border-dashed border-line-2 px-3 py-3 text-[11px] leading-relaxed text-ink-2">
              No versioned artifacts on this project yet. Deep-agent report runs write Markdown
              artifacts (ADRs, gap reports, scoped diffs) into the SDLC virtual filesystem.
            </p>
          ) : (
            <ul className="mt-2 space-y-2">
              {artifacts.map((artifact) => (
                <li key={artifact.id} className="rounded-xl border border-line bg-paper/60">
                  <details>
                    <summary className="cursor-pointer px-2.5 py-2">
                      <span className="flex flex-wrap items-baseline gap-x-2 text-[11px]">
                        <span className="font-mono font-semibold text-ink">{artifact.path}</span>
                        <span className="text-ink-3">{artifact.phase} · v{artifact.version}</span>
                        <span className={`ml-auto rounded-full px-1.5 py-0.5 text-[8px] font-bold ${artifact.status === "published" ? "bg-mint-100 text-mint-800" : "bg-sun-100 text-sun-800"}`}>
                          {artifact.status}
                        </span>
                      </span>
                      <span className="mt-1 flex flex-wrap items-center gap-1">
                        {artifact.fromThisRun && <span className="rounded-full bg-plum-100 px-1.5 py-0.5 text-[8px] font-semibold text-plum-800">this run</span>}
                        {artifact.publishedReportId !== null && (
                          <span className="rounded-full bg-lake-100 px-1.5 py-0.5 text-[8px] font-semibold text-lake-800">published as report</span>
                        )}
                        {artifact.pushedTo.map((target) => (
                          <span key={target} className="rounded-full bg-mint-100 px-1.5 py-0.5 text-[8px] font-semibold text-mint-800">
                            pushed to {target === "github" ? "GitHub" : "Jira"}
                          </span>
                        ))}
                        <span className="font-mono text-[8px] text-ink-3">
                          {artifact.byteLength} B · sha {artifact.sha256.slice(0, 8)} · {artifact.authorName}
                        </span>
                      </span>
                    </summary>
                    <div className="px-2.5 pb-2.5">
                      <pre className="thin-scroll max-h-64 overflow-auto rounded-lg bg-paper p-3 font-mono text-[11px] leading-5 whitespace-pre-wrap text-ink ring-1 ring-line">
                        {artifact.content}
                        {artifact.contentTruncated ? "\n… (truncated)" : ""}
                      </pre>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm mt-1"
                        onClick={() => setSelection({ label: `artifact · ${artifact.path}`, payload: { ...artifact, content: undefined } })}
                      >
                        Inspect metadata
                      </button>
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </div>
  );
}

export function CockpitTracesTab({ panel }: { panel: DelegationCockpitModel }) {
  const { otelCostByPhase, otelSpans, run, setSelection, traces } = panel;
  return (
        <div>
          <p className="flex items-center gap-1.5 text-[10px] font-semibold tracking-wide text-ink-3 uppercase">
            <Activity size={11} aria-hidden="true" />
            Distributed trace tree
            <span className="ml-auto font-mono text-[9px]">{traces.length} spans</span>
          </p>
          {otelSpans.length > 0 && <TraceViewer spans={otelSpans} costByPhase={otelCostByPhase} />}
          {traces.length === 0 ? (
            <p className="mt-2 rounded-lg border border-dashed border-line-2 px-3 py-3 text-[11px] leading-relaxed text-ink-2">
              No provider calls are correlated with this run yet. Spans appear as the durable
              worker calls models; latency and token counts are provider-reported.
            </p>
          ) : (
            <div className="mt-2 space-y-2">
              <div className="rounded-xl border border-line bg-paper/60 px-2.5 py-2">
                <p className="flex flex-wrap items-baseline gap-x-2 text-[11px]">
                  <span className="font-mono font-semibold text-ink">project_delegation</span>
                  <span className="text-ink-3">run {run?.runId.slice(0, 8)}…</span>
                  <span className="ml-auto font-mono text-[10px] text-ink-2">
                    {traces.reduce((sum, span) => sum + span.latencyMs, 0)} ms total ·{" "}
                    {traces.reduce((sum, span) => sum + (span.totalTokens ?? 0), 0)} tokens
                  </span>
                </p>
                <ul className="mt-1.5 space-y-1 border-l-2 border-line pl-2.5">
                  {traces.map((span) => (
                    <li key={span.callId}>
                      <button
                        type="button"
                        onClick={() => setSelection({ label: `span · ${span.callId.slice(0, 8)}`, payload: { ...span } })}
                        className="w-full rounded-lg border border-line bg-paper px-2 py-1.5 text-left hover:border-mint-300"
                      >
                        <p className="flex flex-wrap items-baseline gap-x-2 text-[10px]">
                          <span className="font-mono font-semibold text-ink">{span.actorName || "system"}</span>
                          <span className="text-ink-3">{span.provider} · {span.modelId}</span>
                          <span className={`ml-auto font-semibold ${span.status === "success" ? "text-mint-800" : "text-clay-800"}`}>
                            {span.status}
                          </span>
                        </p>
                        <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2 font-mono text-[9px] text-ink-3">
                          <span>{span.latencyMs} ms</span>
                          {span.inputTokens !== null && <span>in {span.inputTokens}</span>}
                          {span.outputTokens !== null && <span>out {span.outputTokens}</span>}
                          <span className="ml-auto">{span.createdAt.slice(11, 19) || span.createdAt.slice(0, 10)}</span>
                        </p>
                        <p className="mt-0.5 font-mono text-[8px] text-ink-3">
                          call {span.callId.slice(0, 12)}… · {span.workflow}
                        </p>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
              <p className="text-[9px] leading-relaxed text-ink-3">
                Parent-to-leaf spans grouped under the delegation run. Latency and token usage are
                provider-reported per call; open a call in{" "}
                <Link href="/ai-calls" className="font-semibold text-mint-800 underline-offset-2 hover:underline">
                  AI call telemetry
                </Link>{" "}
                for the redacted request record.
              </p>
            </div>
          )}
        </div>
  );
}
