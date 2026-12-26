"use client";

import { ChevronLeft, ChevronRight, Clock } from "lucide-react";
import { Chip } from "@/components/ui";
import { PROVIDER_LABEL, type Provider } from "@/shared/model";
import { AI_CALL_PAGE_SIZE, AI_CALL_STATUS_LABEL, AI_CALL_WORKFLOW_LABEL, type AiCallFilters, type AiCallPageDTO } from "@/features/telemetry/ui/ai-call-vocab";
import { EndpointListCell } from "@/features/audit/ui/EndpointCells";
import { STATUS_TONE, WORKFLOW_TONE, dayOf, num, hrefFor } from "./ai-calls-helpers";
import { NoUsage } from "./AiCallsAggregatePanel";

/**
 The AI Calls history table: paged call rows with archive actions.
 */
/* ---------- history table ---------- */

export function HistoryTable({
  page,
  filters,
  selectedCall,
  archivedCount,
}: {
  page: AiCallPageDTO;
  filters: AiCallFilters;
  selectedCall: string | null;
  archivedCount: number;
}) {
  return (
    <section className="card mt-4 overflow-hidden" aria-labelledby="ai-history-title">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
        <h2 id="ai-history-title" className="flex items-center gap-1.5 font-display text-[15px] font-bold">
          <Clock size={15} className="text-lake-800" aria-hidden="true" /> Call history
        </h2>
        <Chip tone="lake" dot>
          {page.total.toLocaleString()} {page.total === 1 ? "call" : "calls"} in this filter
        </Chip>
        {archivedCount > 0 && <Chip tone="plum">{archivedCount.toLocaleString()} archived in this view</Chip>}
        <span className="ml-auto text-[11px] text-ink-3">
          Page {page.page} of {page.pages} · {AI_CALL_PAGE_SIZE} per page
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[1180px] border-collapse text-left text-[12px]">
          <thead>
            <tr className="bg-paper text-[10px] tracking-wide uppercase text-ink-3">
              <th scope="col" className="px-3 py-2 font-semibold">Time (UTC)</th>
              <th scope="col" className="px-3 py-2 font-semibold">Provider / model</th>
              <th scope="col" className="px-3 py-2 font-semibold">Endpoint</th>
              <th scope="col" className="px-3 py-2 font-semibold">Workflow</th>
              <th scope="col" className="px-3 py-2 font-semibold">Bot</th>
              <th scope="col" className="px-3 py-2 font-semibold">Status</th>
              <th scope="col" className="px-3 py-2 text-right font-semibold">Latency</th>
              <th scope="col" className="px-3 py-2 text-right font-semibold">In / out</th>
              <th scope="col" className="px-3 py-2 font-semibold">Usage</th>
              <th scope="col" className="px-3 py-2 text-right font-semibold">Detail</th>
            </tr>
          </thead>
          <tbody>
            {page.rows.map((row) => {
              const open = row.callId === selectedCall;
              return (
                <tr
                  key={row.callId}
                  className={`border-t border-line align-middle ${open ? "bg-mint-50/60" : ""} ${row.archived ? "opacity-75" : ""}`}
                >
                  <td className="px-3 py-2 whitespace-nowrap font-mono text-[11px] text-ink-3">
                    {dayOf(row.createdAt)} {row.createdAt.slice(11, 19)}
                  </td>
                  <td className="px-3 py-2">
                    <span className="font-mono text-[11px] font-semibold">{row.modelId}</span>
                    <span className="block text-[10px] text-ink-3">{PROVIDER_LABEL[row.provider]}</span>
                  </td>
                  <td className="px-3 py-2">
                    <EndpointListCell row={row} />
                  </td>
                  <td className="px-3 py-2">
                    <Chip tone={WORKFLOW_TONE[row.workflow]}>{AI_CALL_WORKFLOW_LABEL[row.workflow]}</Chip>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">{row.actorName || "System"}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <span className="inline-flex items-center gap-1">
                      <Chip tone={STATUS_TONE[row.status]}>{AI_CALL_STATUS_LABEL[row.status]}</Chip>
                      {row.archived && <Chip tone="clay">Archived</Chip>}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{row.latencyMs.toLocaleString("en-US")} ms</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {row.usageSource === "provider" ? `${num(row.inputTokens)} / ${num(row.outputTokens)}` : <NoUsage />}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap text-[11px] text-ink-3">
                    {row.usageSource === "provider" ? "Provider-reported" : "Not reported"}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <a
                      href={hrefFor(filters, row.callId)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-mint-800 hover:underline"
                      aria-current={open ? "true" : undefined}
                    >
                      {open ? "Open" : "Inspect"} <ChevronRight size={11} aria-hidden="true" />
                    </a>
                  </td>
                </tr>
              );
            })}
            {page.rows.length === 0 && (
              <tr>
                <td colSpan={10} className="px-3 py-8 text-center text-ink-3">
                  No AI calls match this filter yet. Calls appear here the moment a bot reaches a provider — or is
                  assigned a model whose key slot is empty.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-line px-4 py-2">
        {page.page > 1 && (
          <a href={hrefFor(filters, selectedCall, { page: page.page - 1 })} className="btn btn-sm btn-ghost">
            <ChevronLeft size={13} aria-hidden="true" /> Previous
          </a>
        )}
        {page.page < page.pages && (
          <a href={hrefFor(filters, selectedCall, { page: page.page + 1 })} className="btn btn-sm btn-ghost">
            Next <ChevronRight size={13} aria-hidden="true" />
          </a>
        )}
      </div>
    </section>
  );
}
