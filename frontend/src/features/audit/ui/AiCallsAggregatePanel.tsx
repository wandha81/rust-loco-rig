"use client";

import { Gauge } from "lucide-react";
import { Chip } from "@/components/ui";
import { PROVIDER_LABEL, type Provider } from "@/shared/model";
import { AI_CALL_WORKFLOW_LABEL, type AiCallAggregateDTO, type AiCallFilters } from "@/features/telemetry/ui/ai-call-vocab";
import { WORKFLOW_TONE, num, hrefFor } from "./ai-calls-helpers";

/**
 The AI Calls aggregate visualiser (totals, breakdowns, and the
 * no-usage-reported marker).
 */
/* ---------- aggregate visualiser ---------- */

export function AggregatePanel({ aggregates, filters }: { aggregates: AiCallAggregateDTO[]; filters: AiCallFilters }) {
  const totals = aggregates.reduce(
    (acc, group) => ({
      calls: acc.calls + group.calls,
      errors: acc.errors + group.errors,
      inputTokens: acc.inputTokens + group.inputTokens,
      outputTokens: acc.outputTokens + group.outputTokens,
      cacheReadTokens: acc.cacheReadTokens + group.cacheReadTokens,
      reported: acc.reported + group.reported,
    }),
    { calls: 0, errors: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, reported: 0 },
  );
  const errorRate = totals.calls ? Math.round((totals.errors / totals.calls) * 1000) / 10 : 0;

  return (
    <section className="card mt-4 p-4" aria-labelledby="ai-aggregates-title">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="ai-aggregates-title" className="flex items-center gap-1.5 font-display text-[15px] font-bold">
          <Gauge size={15} className="text-mint-800" aria-hidden="true" /> Usage and latency
        </h2>
        <Chip tone="lake" dot>
          {totals.calls.toLocaleString()} {totals.calls === 1 ? "call" : "calls"} in this filter
        </Chip>
        <Chip tone={totals.errors ? "clay" : "mint"}>
          {totals.errors.toLocaleString()} not successful · {errorRate}%
        </Chip>
        <Chip tone="neutral">Provider-reported tokens</Chip>
        <span className="ml-auto text-[11px] text-ink-3">
          {totals.reported.toLocaleString()} of {totals.calls.toLocaleString()} calls reported usage
        </span>
      </div>

      <dl className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: "Input tokens", value: totals.inputTokens, hint: "provider-reported" },
          { label: "Output tokens", value: totals.outputTokens, hint: "provider-reported" },
          { label: "Cache read", value: totals.cacheReadTokens, hint: "provider-reported" },
          { label: "Reported calls", value: totals.reported, hint: "of all calls in view" },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border border-line bg-paper px-3 py-2">
            <dt className="text-[10px] tracking-wide uppercase text-ink-3">{stat.label}</dt>
            <dd className="mt-0.5 font-display text-[19px] font-bold tabular-nums">
              {stat.value.toLocaleString("en-US")}
            </dd>
            <p className="text-[10px] text-ink-3">{stat.hint}</p>
          </div>
        ))}
      </dl>

      {aggregates.length === 0 ? (
        <p className="mt-3 rounded-xl border border-line bg-paper px-3 py-3 text-[12px] text-ink-3">
          No calls match this filter, so there is nothing to chart. Widen the dates or clear the model.
        </p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-left text-[12px]">
            <caption className="sr-only">
              Calls, failures, provider-reported tokens and latency per provider, model and workflow
            </caption>
            <thead>
              <tr className="bg-paper text-[10px] tracking-wide uppercase text-ink-3">
                <th scope="col" className="px-3 py-2 font-semibold">Provider / model</th>
                <th scope="col" className="px-3 py-2 font-semibold">Workflow</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Calls</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Failed</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Input</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Output</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Cache read</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Avg</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">p95 (sampled)</th>
              </tr>
            </thead>
            <tbody>
              {aggregates.map((group) => {
                const key = `${group.provider}:${group.modelId}:${group.workflow}`;
                const drill = hrefFor(
                  { ...filters, provider: group.provider, modelId: group.modelId, workflow: group.workflow },
                  null,
                );
                return (
                  <tr key={key} className="border-t border-line align-middle">
                    <td className="px-3 py-2">
                      <a
                        href={drill}
                        className="font-mono text-[11px] font-semibold text-mint-800 hover:underline"
                        title="Narrow the page to this provider, model and workflow"
                      >
                        {PROVIDER_LABEL[group.provider]} · {group.modelId}
                      </a>
                    </td>
                    <td className="px-3 py-2">
                      <Chip tone={WORKFLOW_TONE[group.workflow]}>{AI_CALL_WORKFLOW_LABEL[group.workflow]}</Chip>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{group.calls.toLocaleString("en-US")}</td>
                    <td className={`px-3 py-2 text-right tabular-nums ${group.errors ? "font-semibold text-clay-800" : ""}`}>
                      {group.errors.toLocaleString("en-US")}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {group.reported === 0 ? <NoUsage /> : group.inputTokens.toLocaleString("en-US")}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {group.reported === 0 ? <NoUsage /> : group.outputTokens.toLocaleString("en-US")}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {group.reported === 0 ? <NoUsage /> : group.cacheReadTokens.toLocaleString("en-US")}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{num(group.avgLatencyMs)} ms</td>
                    <td className="px-3 py-2 text-right tabular-nums">{num(group.p95LatencyMs)} ms</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <p className="mt-2 text-[11px] leading-relaxed text-ink-3">
        Token columns are the counts the provider returned; calls that reported nothing say{" "}
        <span className="font-semibold">no usage reported</span> and are never estimated. p95 is taken from at most 200
        latencies per group, so it is a sample, not the exact percentile.
      </p>
    </section>
  );
}

export function NoUsage() {
  return <span className="text-[10px] font-semibold text-ink-3">no usage reported</span>;
}
