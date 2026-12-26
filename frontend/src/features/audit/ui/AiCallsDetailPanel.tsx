"use client";

import { useState } from "react";
import { AlertTriangle, ArrowLeft, Eye, EyeOff, Lock, ShieldCheck } from "lucide-react";
import { Chip } from "@/components/ui";
import { PROVIDER_LABEL, type Provider } from "@/shared/model";
import { AI_CALL_ERROR_CATEGORY_LABEL, AI_CALL_STATUS_LABEL, AI_CALL_WORKFLOW_LABEL, type AiCallDetailDTO, type AiCallFilters } from "@/features/telemetry/ui/ai-call-vocab";
import type { AiCallSpanDTO } from "@/features/telemetry";
import { endpointMetadataRows } from "@/features/audit/ui/EndpointCells";
import { PromptComponents } from "@/features/audit/ui/PromptComponents";
import { SpanWaterfall } from "@/features/telemetry/ui/SpanWaterfall";
import { BODY_PREVIEW_CHARS, STATUS_TONE, WORKFLOW_TONE, timeOf, num, hrefFor } from "./ai-calls-helpers";

/**
 One selected call's diagnostics: usage figures, header tables,
 * prompt/body blocks, and the span waterfall.
 */
/* ---------- detail panel ---------- */

export function DetailPanel({
  detail,
  spans,
  requestedCallId,
  filters,
}: {
  detail: AiCallDetailDTO | null;
  spans: AiCallSpanDTO[];
  requestedCallId: string | null;
  filters: AiCallFilters;
}) {
  // The console keys this component on the selected call, so this state always starts fresh.
  const [showAllBody, setShowAllBody] = useState(false);
  const [showRawUsage, setShowRawUsage] = useState(false);

  if (!requestedCallId) return null;

  const back = hrefFor(filters, null, { call: null });

  if (!detail) {
    return (
      <section className="card mt-4 p-4" aria-labelledby="ai-detail-missing">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="ai-detail-missing" className="flex items-center gap-1.5 font-display text-[15px] font-bold">
            <AlertTriangle size={15} className="text-clay-800" aria-hidden="true" /> That call is no longer available.
          </h2>
          <a href={back} className="btn btn-sm btn-ghost ml-auto">
            <ArrowLeft size={13} aria-hidden="true" /> Back to the list
          </a>
        </div>
        <p className="mt-2 text-[12px] leading-relaxed text-ink-2">
          No record matches <code className="font-mono text-[11px]">{requestedCallId}</code>. A call id is only ever
          removed by a database reset — retention hides a row instead, so try the{" "}
          <a href={hrefFor({ ...filters, archived: "archived" }, null)} className="font-semibold text-mint-800 hover:underline">
            archived view
          </a>
          .
        </p>
      </section>
    );
  }

  const metadata: { label: string; value: React.ReactNode }[] = [
    { label: "Call id", value: <code className="font-mono text-[11px] break-all">{detail.callId}</code> },
    { label: "Recorded", value: timeOf(detail.createdAt) },
    { label: "Provider", value: `${PROVIDER_LABEL[detail.provider]} · ${detail.modelId}` },
    { label: "Workflow", value: AI_CALL_WORKFLOW_LABEL[detail.workflow] },
    { label: "Bot", value: detail.actorName || "System" },
    { label: "Status", value: AI_CALL_STATUS_LABEL[detail.status] },
    { label: "Failure class", value: detail.errorCategory ? AI_CALL_ERROR_CATEGORY_LABEL[detail.errorCategory] : "—" },
    ...endpointMetadataRows(detail),
    { label: "Latency", value: `${detail.latencyMs.toLocaleString("en-US")} ms` },
    { label: "Provider request id", value: detail.providerRequestId ?? "—" },
    {
      label: "Payload size",
      value: `${detail.requestBytes.toLocaleString("en-US")} B in · ${detail.responseBytes.toLocaleString("en-US")} B out`,
    },
    {
      label: "Input / output tokens",
      value:
        detail.usageSource === "provider" ? `${num(detail.inputTokens)} / ${num(detail.outputTokens)}` : "no usage reported",
    },
    { label: "Cache read / write", value: detail.usageSource === "provider" ? `${num(detail.cacheReadTokens)} / ${num(detail.cacheCreationTokens)}` : "no usage reported" },
    { label: "Request hash", value: detail.requestHash ? <code className="font-mono text-[10px] break-all">{detail.requestHash}</code> : "—" },
    { label: "Archived", value: detail.archivedAt ? timeOf(detail.archivedAt) : "No" },
  ];

  return (
    <section className="card mt-4 p-4" aria-labelledby="ai-detail-title">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="ai-detail-title" className="font-display text-[15px] font-bold">
          Call detail
        </h2>
        <Chip tone={STATUS_TONE[detail.status]}>{AI_CALL_STATUS_LABEL[detail.status]}</Chip>
        <Chip tone={WORKFLOW_TONE[detail.workflow]}>{AI_CALL_WORKFLOW_LABEL[detail.workflow]}</Chip>
        {detail.archived && <Chip tone="clay">Archived</Chip>}
        <a href={back} className="btn btn-sm btn-ghost ml-auto">
          <ArrowLeft size={13} aria-hidden="true" /> Back to the list
        </a>
      </div>

      <dl className="mt-3 grid gap-x-4 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
        {metadata.map((row) => (
          <div key={row.label}>
            <dt className="text-[10px] tracking-wide uppercase text-ink-3">{row.label}</dt>
            <dd className="text-[12px] text-ink">{row.value}</dd>
          </div>
        ))}
      </dl>

      <PromptComponents detail={detail} />

      <HeaderTable title="Request headers" headers={detail.requestHeaders} empty="No request headers were recorded." />
      <HeaderTable title="Response headers" headers={detail.responseHeaders} empty="No response headers were recorded." />

      <BodyBlock
        title="Request body"
        body={detail.requestBody}
        captured={detail.bodyCaptured}
        truncated={detail.bodyTruncated}
        showAll={showAllBody}
        onToggle={() => setShowAllBody((value) => !value)}
      />
      <BodyBlock
        title="Response body"
        body={detail.responseBody}
        captured={detail.bodyCaptured}
        truncated={detail.bodyTruncated}
        showAll={showAllBody}
        onToggle={() => setShowAllBody((value) => !value)}
      />

      <div className="mt-4">
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => setShowRawUsage((value) => !value)} aria-expanded={showRawUsage}>
          {showRawUsage ? <EyeOff size={13} aria-hidden="true" /> : <Eye size={13} aria-hidden="true" />}
          {showRawUsage ? "Hide raw usage" : "Show raw usage"}
        </button>
        {showRawUsage && (
          <pre className="mt-2 max-h-[240px] overflow-auto rounded-xl border border-line bg-paper p-3 font-mono text-[11px] leading-relaxed text-ink-2">
            {detail.usageRaw ? JSON.stringify(detail.usageRaw, null, 2) : "The provider returned no usage object."}
          </pre>
        )}
      </div>

      <SpanWaterfall spans={spans} callHref={(callId) => hrefFor(filters, callId)} selectedCallId={detail.callId} />
    </section>
  );
}

export function HeaderTable({
  title,
  headers,
  empty,
}: {
  title: string;
  headers: Record<string, string> | null;
  empty: string;
}) {
  const entries = headers ? Object.entries(headers) : [];
  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex items-center gap-1.5 text-[12px] font-bold">
          <ShieldCheck size={13} className="text-mint-800" aria-hidden="true" /> {title}
        </h3>
        <Chip tone="neutral">
          <Lock size={10} aria-hidden="true" /> Redacted
        </Chip>
      </div>
      {entries.length === 0 ? (
        <p className="mt-1 text-[12px] text-ink-3">{empty}</p>
      ) : (
        <div className="mt-1.5 overflow-x-auto">
          <table className="w-full min-w-[420px] border-collapse text-left text-[11px]">
            <tbody>
              {entries.map(([name, value]) => (
                <tr key={name} className="border-t border-line">
                  <th scope="row" className="w-[42%] px-2 py-1.5 font-mono font-semibold text-ink-2 align-top">
                    {name}
                  </th>
                  <td className={`px-2 py-1.5 break-all font-mono ${value === "[redacted]" ? "text-ink-3 italic" : "text-ink"}`}>
                    {value}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function BodyBlock({
  title,
  body,
  captured,
  truncated,
  showAll,
  onToggle,
}: {
  title: string;
  body: string | null;
  captured: boolean;
  truncated: boolean;
  showAll: boolean;
  onToggle: () => void;
}) {
  const content = body ?? "";
  const preview = content.length > BODY_PREVIEW_CHARS ? content.slice(0, BODY_PREVIEW_CHARS) : content;
  const hasMore = content.length > BODY_PREVIEW_CHARS;
  const shown = showAll ? content : preview;

  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-[12px] font-bold">{title}</h3>
        {captured && truncated && <Chip tone="clay">Truncated at capture</Chip>}
        {captured && hasMore && <Chip tone="sun">Previewing {BODY_PREVIEW_CHARS.toLocaleString("en-US")} of {content.length.toLocaleString("en-US")} chars</Chip>}
      </div>
      {!captured ? (
        <p className="mt-1 rounded-xl border border-line bg-paper px-3 py-2 text-[12px] text-ink-3">
          <span className="inline-flex items-center gap-1.5">
            <EyeOff size={12} aria-hidden="true" /> Body capture was off for this call.
          </span>{" "}
          Only the size and hash were recorded, so the prompt content is not stored anywhere.
        </p>
      ) : content.length === 0 ? (
        <p className="mt-1 rounded-xl border border-line bg-paper px-3 py-2 text-[12px] text-ink-3">
          Capture was on, but this body was empty.
        </p>
      ) : (
        <>
          <pre className="mt-1 max-h-[320px] overflow-auto rounded-xl border border-line bg-paper p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-all text-ink-2">
            {shown}
          </pre>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-ink-3">
            <span>
              {shown.length.toLocaleString("en-US")} of {content.length.toLocaleString("en-US")} stored characters shown
            </span>
            {hasMore && (
              <button type="button" className="btn btn-sm btn-ghost" onClick={onToggle} aria-expanded={showAll}>
                {showAll ? "Show less" : "Show the rest"}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
