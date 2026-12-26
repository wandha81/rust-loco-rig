import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, FileClock, Info, Lock } from "lucide-react";
import { Chip, PageHeader } from "@/components/ui";
import { requireStaffAccess } from "@/features/identity";
import { isAuthDisabled } from "@/platform/auth/session-rules";
import { getToolCallInspection } from "@/features/tooling/infrastructure/inspection";
import { listApprovalChannelEvents } from "@/features/approvals/infrastructure/channel-events";
import { ApprovalChannelEvents } from "@/features/audit/ui/ApprovalChannelEvents";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Audit · tool call" };

const short = (iso: string | null) => (iso ? `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC` : "—");

/**
 * Read-only detail for one harness tool execution: the arguments it received, the result or
 * safe failure it recorded, and the approve/reject requests captured for it.
 *
 * The stored arguments and result can hold file contents, database rows or response bodies, so
 * the page is staff-only and refuses demo mode.
 */
export default async function ToolCallAuditPage({
  params,
}: {
  params: Promise<{ requestId: string }>;
}) {
  const { requestId } = await params;
  await requireStaffAccess({ next: `/audit/tool/${encodeURIComponent(requestId)}` });

  const back = (
    <Link href="/audit" className="inline-flex items-center gap-1 text-[12px] font-semibold text-ink-2 hover:text-ink">
      <ArrowLeft size={13} aria-hidden="true" /> Back to the audit log
    </Link>
  );

  if (isAuthDisabled()) {
    return (
      <div className="mx-auto w-full max-w-[760px] px-4 py-12 sm:px-8">
        {back}
        <h1 className="mt-3 font-display text-2xl font-bold">Tool details need a real session</h1>
        <p className="mt-2 text-[13px] leading-relaxed text-ink-2">
          Authentication is disabled in this process. Stored arguments and results can contain credentials,
          file contents or private data, so this view is available only after signing in with the workspace
          account.
        </p>
      </div>
    );
  }

  const inspection = await getToolCallInspection(requestId);

  if (!inspection) {
    return (
      <div className="mx-auto w-full max-w-[760px] px-4 py-12 sm:px-8">
        {back}
        <h1 className="mt-3 font-display text-2xl font-bold">No tool execution under that id</h1>
        <p className="mt-2 text-[13px] leading-relaxed text-ink-2">
          <code className="font-mono">{requestId}</code> is not a stored tool request.
        </p>
      </div>
    );
  }

  const channelEvents = await listApprovalChannelEvents(inspection.requestId).catch(() => []);
  const failed = inspection.status === "failed" || inspection.status === "denied";

  return (
    <div className="mx-auto w-full max-w-[1080px] px-4 py-8 sm:px-8 lg:py-12">
      {back}

      <div className="mt-2">
        <PageHeader eyebrow="Audit · tool call" title={`${inspection.toolName} v${inspection.toolVersion}`}>
          The arguments this tool received and the result or safe failure it recorded, read straight from the
          execution record. Nothing here can be edited, replayed or deleted.
        </PageHeader>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2 text-[12px] text-ink-2">
        <Chip tone={failed ? "clay" : inspection.status === "succeeded" ? "mint" : "lake"} dot>
          {inspection.status.replace(/_/g, " ")}
        </Chip>
        <Chip tone="neutral">requested by {inspection.principalName || "System"}</Chip>
        <Chip tone="neutral">source {inspection.principalSource}</Chip>
        <Chip tone="neutral">at {short(inspection.createdAt)}</Chip>
        {inspection.completedAt && <Chip tone="neutral">finished {short(inspection.completedAt)}</Chip>}
        {inspection.approvalChannel && <Chip tone="plum">approved via {inspection.approvalChannel}</Chip>}
        {inspection.errorCategory && <Chip tone="clay">{inspection.errorCategory}</Chip>}
      </div>

      {inspection.errorDetail && (
        <p className="mt-3 rounded-xl bg-clay-100 px-3 py-2 text-[13px] text-clay-800">{inspection.errorDetail}</p>
      )}

      <section className="card mt-4 overflow-hidden" aria-labelledby="tool-request">
        <h2 id="tool-request" className="border-b border-line px-4 py-2.5 font-display text-[14px] font-bold">
          Request
        </h2>
        <div className="space-y-3 p-4">
          <JsonBlock title="arguments_json" value={inspection.request.json} />
          {inspection.request.body !== null && (
            <BodyBlock title="Payload" body={inspection.request.body} />
          )}
        </div>
      </section>

      <section className="card mt-4 overflow-hidden" aria-labelledby="tool-response">
        <h2 id="tool-response" className="border-b border-line px-4 py-2.5 font-display text-[14px] font-bold">
          Response
        </h2>
        <div className="space-y-3 p-4">
          {inspection.response ? (
            <>
              {inspection.response.truncated && <Chip tone="clay">body truncated by the adapter</Chip>}
              <JsonBlock title="result_json" value={inspection.response.json} />
              {inspection.response.body !== null && <BodyBlock title="Body" body={inspection.response.body} />}
            </>
          ) : (
            <p className="text-[13px] text-ink-3">
              No result was stored{inspection.errorCategory ? `; the tool failed with “${inspection.errorCategory}”` : ""}.
              {inspection.errorDetail ? ` ${inspection.errorDetail}` : ""}
            </p>
          )}
        </div>
      </section>

      <div className="mt-4">
        <ApprovalChannelEvents events={channelEvents} title="Captured approval requests" />
      </div>

      <p className="mt-4 flex items-start gap-1.5 rounded-xl border border-line bg-paper px-3 py-2 text-[11px] leading-relaxed text-ink-3">
        <Info size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
        <span>
          Credential-bearing headers, token-like fields and sensitive URL query values are masked before display.
          Arguments and results are otherwise shown as stored, so they may still contain secrets or personal data the
          tool handled. Access is limited to the signed-in workspace account.
        </span>
      </p>

      <p className="mt-3 flex items-center gap-1.5 text-[11px] text-ink-3">
        <Lock size={12} aria-hidden="true" /> Read-only. No action on this page changes or re-sends the request.
      </p>

      <p className="mt-4 flex items-start gap-1.5 rounded-xl border border-line bg-paper px-3 py-2 text-[11px] leading-relaxed text-ink-3">
        <FileClock size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
        <span>
          This record is the same append-only row the audit log lists. The audit list is capped per source, but this
          page reads the request by id, so it is not affected by that cap.
        </span>
      </p>
    </div>
  );
}

function JsonBlock({ title, value }: { title: string; value: { text: string; truncated: boolean } }) {
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[11px] font-semibold tracking-wide text-ink-3 uppercase">{title}</p>
        {value.truncated && <span className="text-[11px] font-semibold text-clay-800">Truncated for display</span>}
      </div>
      <pre className="mt-1 max-h-96 overflow-auto rounded-lg bg-paper p-3 font-mono text-[11px] leading-5 whitespace-pre-wrap break-words text-ink ring-1 ring-line">
        {value.text}
      </pre>
    </div>
  );
}

function BodyBlock({ title, body }: { title: string; body: string }) {
  return (
    <div>
      <p className="text-[11px] font-semibold tracking-wide text-ink-3 uppercase">{title}</p>
      <pre className="mt-1 max-h-96 overflow-auto rounded-lg bg-paper p-3 font-mono text-[11px] leading-5 whitespace-pre-wrap break-words text-ink ring-1 ring-line">
        {body}
      </pre>
    </div>
  );
}
