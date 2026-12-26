import { Chip } from "@/components/ui";
import type { ApprovalChannelEventDTO } from "@/features/approvals";

/**
 * Read-only list of captured approval-channel requests. Bodies were redacted at write time;
 * this renders exactly what was stored.
 */
export function ApprovalChannelEvents({
  events,
  title = "Captured approval requests",
  empty = null,
}: {
  events: ApprovalChannelEventDTO[];
  title?: string;
  empty?: string | null;
}) {
  if (!events.length) {
    if (!empty) return null;
    return (
      <section className="card overflow-hidden" aria-label={title}>
        <h2 className="border-b border-line px-4 py-2.5 font-display text-[14px] font-bold">{title}</h2>
        <p className="px-4 py-4 text-[12px] text-ink-3">{empty}</p>
      </section>
    );
  }

  return (
    <section className="card overflow-hidden" aria-label={title}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <h2 className="font-display text-[14px] font-bold">{title}</h2>
        <span className="text-[11px] text-ink-3">{events.length} captured</span>
      </div>
      <ul className="divide-y divide-line">
        {events.map((event) => (
          <li key={event.id} className="px-4 py-3">
            <div className="flex flex-wrap items-center gap-2 text-[12px]">
              <Chip tone={event.channel === "telegram" ? "lake" : "neutral"}>{event.channel}</Chip>
              <Chip tone="neutral">{event.surface === "tool_harness" ? "tool harness" : "legacy remote"}</Chip>
              {event.decision && (
                <Chip tone={event.decision === "rejected" ? "clay" : "mint"}>{event.decision}</Chip>
              )}
              {event.outcome && <span className="text-ink-2">outcome: {event.outcome}</span>}
              {event.httpStatus !== null && (
                <span className="font-mono text-[11px] text-ink-3">HTTP {event.httpStatus}</span>
              )}
              <span className="ml-auto font-mono text-[11px] text-ink-3">
                {event.createdAt.slice(0, 16).replace("T", " ")} UTC
              </span>
            </div>
            <p className="mt-1 font-mono text-[11px] break-all text-ink-3">
              {event.method} {event.path}
              {event.toolRequestId ? ` · tool ${event.toolRequestId}` : ""}
              {event.approvalRequestId !== null ? ` · approval #${event.approvalRequestId}` : ""}
              {event.remoteExecutionJobId !== null ? ` · job #${event.remoteExecutionJobId}` : ""}
            </p>
            <details className="mt-2">
              <summary className="cursor-pointer text-[11px] font-semibold text-mint-800">
                Headers and body
              </summary>
              <div className="mt-2 space-y-2">
                <p className="text-[10px] font-semibold tracking-wide text-ink-3 uppercase">Request</p>
                {Object.keys(event.requestHeaders).length > 0 && (
                  <pre className="max-h-60 overflow-auto rounded-lg bg-paper p-2 font-mono text-[11px] leading-5 whitespace-pre-wrap break-words text-ink ring-1 ring-line">
                    {Object.entries(event.requestHeaders)
                      .map(([name, value]) => `${name}: ${value}`)
                      .join("\n")}
                  </pre>
                )}
                {event.requestBody && (
                  <pre className="max-h-80 overflow-auto rounded-lg bg-paper p-2 font-mono text-[11px] leading-5 whitespace-pre-wrap break-words text-ink ring-1 ring-line">
                    {event.requestBody}
                  </pre>
                )}
                {!event.requestBody && Object.keys(event.requestHeaders).length === 0 && (
                  <p className="text-[11px] text-ink-3">Nothing was captured for this request.</p>
                )}

                <p className="pt-1 text-[10px] font-semibold tracking-wide text-ink-3 uppercase">
                  Response{event.responseStatus !== null ? ` · HTTP ${event.responseStatus}` : ""}
                </p>
                {Object.keys(event.responseHeaders).length > 0 && (
                  <pre className="max-h-60 overflow-auto rounded-lg bg-paper p-2 font-mono text-[11px] leading-5 whitespace-pre-wrap break-words text-ink ring-1 ring-line">
                    {Object.entries(event.responseHeaders)
                      .map(([name, value]) => `${name}: ${value}`)
                      .join("\n")}
                  </pre>
                )}
                {event.responseBody ? (
                  <pre className="max-h-80 overflow-auto rounded-lg bg-paper p-2 font-mono text-[11px] leading-5 whitespace-pre-wrap break-words text-ink ring-1 ring-line">
                    {event.responseBody}
                  </pre>
                ) : (
                  <p className="text-[11px] text-ink-3">No response body was captured.</p>
                )}

                {event.bodyTruncated && (
                  <p className="text-[11px] font-semibold text-clay-800">A body was truncated for display.</p>
                )}
                <p className="text-[11px] text-ink-3">
                  request body sha256: <span className="font-mono">{event.bodyHash || "none"}</span>
                </p>
              </div>
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}
