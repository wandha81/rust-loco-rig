import type { Metadata } from "next";
import Link from "next/link";
import { FileText } from "lucide-react";
import { Chip, PageHeader, type Tone } from "@/components/ui";
import { LiveRefresh } from "@/components/ui";
import { requireStaffAccess } from "@/features/identity";
import { toolHarnessFlagLines } from "@/features/chat/domain/loop-contract";
import {
  listToolApprovals,
  toolApprovalStatusCounts,
  type ToolApprovalListRow,
} from "@/features/approvals/infrastructure/ingress/session";
import { TOOL_REQUEST_STATUSES, TOOL_REQUEST_STATUS_LABEL, type ToolRequestStatus } from "@/shared/tooling";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Tool approvals" };

const FILTERS: Array<{ value: "" | ToolRequestStatus; label: string }> = [
  { value: "", label: "All" },
  ...TOOL_REQUEST_STATUSES.map((status) => ({
    value: status as ToolRequestStatus,
    label: TOOL_REQUEST_STATUS_LABEL[status],
  })),
];

const STATUS_TONE: Record<ToolRequestStatus, Tone> = {
  received: "neutral",
  awaiting_approval: "sun",
  approved: "lake",
  running: "plum",
  succeeded: "mint",
  failed: "clay",
  denied: "clay",
  rejected: "clay",
  expired: "neutral",
};

const EMPTY_COUNTS = Object.fromEntries(
  TOOL_REQUEST_STATUSES.map((status) => [status, 0]),
) as Record<ToolRequestStatus, number>;

const AGE_UNITS: Array<{ unit: "d" | "h" | "m"; ms: number }> = [
  { unit: "d", ms: 24 * 60 * 60 * 1000 },
  { unit: "h", ms: 60 * 60 * 1000 },
  { unit: "m", ms: 60 * 1000 },
];

function isStatus(value: string): value is ToolRequestStatus {
  return (TOOL_REQUEST_STATUSES as readonly string[]).includes(value);
}

function ageLabel(createdAt: string): string {
  const created = Date.parse(createdAt);
  if (!Number.isFinite(created)) return "unknown";
  const elapsed = Math.max(0, Date.now() - created);
  for (const { unit, ms } of AGE_UNITS) {
    if (elapsed >= ms) return `${Math.floor(elapsed / ms)}${unit}`;
  }
  return "just now";
}

function utcStamp(value: string | null): string {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "—";
  return `${parsed.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function requestOutcome(row: ToolApprovalListRow): string {
  if (row.decision) {
    return row.approverName
      ? `${row.decision} by ${row.approverName}${row.decidedAt ? ` · ${utcStamp(row.decidedAt)}` : ""}`
      : `${row.decision}${row.decidedAt ? ` · ${utcStamp(row.decidedAt)}` : ""}`;
  }
  if (row.status === "awaiting_approval") {
    return row.challengeIssued ? "Approval notice issued" : "No notice sent — resolve it here";
  }
  if (row.status === "received" || row.status === "running") {
    return "The harness is processing this request.";
  }
  return row.errorDetail
    ? `${row.errorCategory ? `${row.errorCategory}: ` : ""}${row.errorDetail}`
    : "This request has been resolved.";
}

/**
 * The tool-approval console.
 *
 * This page is read-only: every request links to the review page, and a decision is recorded only
 * through the POST endpoint. Demo mode is excluded because approving a tool mutation requires a
 * real staff session.
 */
export default async function ToolApprovalsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const access = await requireStaffAccess();

  if (access.mode === "demo") {
    return (
      <div className="mx-auto w-full max-w-[1080px] px-4 py-8 sm:px-8 lg:py-12">
        <PageHeader eyebrow="Control" title="Tool approvals">
          Every tool request and its queue state. Approving or rejecting a request requires a real
          staff session.
        </PageHeader>
        <p className="mt-4 rounded-xl bg-sun-100 px-3 py-2 text-[13px] font-medium text-sun-800">
          Authentication is disabled in this process. Sign in with the workspace account before
          reviewing or deciding any tool request.
        </p>
      </div>
    );
  }

  const params = await searchParams;
  const requested = typeof params.status === "string" ? params.status : "";
  const status = isStatus(requested) ? requested : undefined;
  const [rows, counts] = await Promise.all([
    listToolApprovals({ status, limit: 100 }).catch(() => []),
    toolApprovalStatusCounts().catch(() => EMPTY_COUNTS),
  ]);
  const total = TOOL_REQUEST_STATUSES.reduce((sum, key) => sum + counts[key], 0);
  const flagLines = toolHarnessFlagLines(process.env);

  return (
    <div className="mx-auto w-full max-w-[1080px] px-4 py-8 sm:px-8 lg:py-12">
      <PageHeader
        eyebrow="Control"
        title="Tool approvals"
        aside={
          <div className="flex flex-wrap items-center gap-2">
            <LiveRefresh intervalMs={15_000} />
            <Link href="/meetings" className="btn btn-sm btn-outline">
              Meetings
            </Link>
          </div>
        }
      >
        Every tool request, its queue state and the review entry point. Opening a request decides
        nothing; a decision is recorded only when you confirm on the review page. Filter by status
        to see pending work or the full history.
      </PageHeader>

      <nav aria-label="Filter tool approvals by status" className="mt-4 flex flex-wrap gap-1.5">
        {FILTERS.map((filter) => {
          const active = status === (filter.value || undefined);
          const count = filter.value ? counts[filter.value] : total;
          return (
            <Link
              key={filter.value || "all"}
              href={filter.value ? `/tool-approvals?status=${filter.value}` : "/tool-approvals"}
              aria-current={active ? "page" : undefined}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-[12px] font-semibold transition-colors ${
                active
                  ? "border-ink bg-ink text-on-ink"
                  : "border-line-2 bg-surface text-ink-2 hover:border-ink-3 hover:text-ink"
              }`}
            >
              {filter.label}
              <span className={`font-mono text-[10px] ${active ? "opacity-70" : "text-ink-3"}`}>{count}</span>
            </Link>
          );
        })}
      </nav>

      <p className="mt-4 text-[12px] text-ink-3">
        {rows.length === 1 ? "1 request" : `${rows.length} requests`} in this view
        {status ? ` · filtered to ${TOOL_REQUEST_STATUS_LABEL[status].toLowerCase()}` : " · newest first"}
      </p>

      {rows.length === 0 ? (
        <p className="mt-3 rounded-xl border border-dashed border-line-2 p-6 text-center text-[13px] text-ink-2">
          No tool requests match this filter.
        </p>
      ) : (
        <ul className="mt-3 space-y-3">
          {rows.map((row) => {
            const tone = STATUS_TONE[row.status] ?? "neutral";
            const pending = row.status === "awaiting_approval";
            return (
              <li key={row.requestId}>
                <article className="card p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-[15px] font-semibold">
                          {row.toolName} <span className="font-normal text-ink-3">v{row.toolVersion}</span>
                        </h2>
                        <Chip tone={tone} dot={pending}>
                          {TOOL_REQUEST_STATUS_LABEL[row.status] ?? row.status}
                        </Chip>
                      </div>
                      <p className="mt-1 text-[12px] text-ink-3">
                        Requested by {row.principalName || "System"} · source {row.source} ·{" "}
                        {utcStamp(row.createdAt)} · {ageLabel(row.createdAt)} old
                      </p>
                      <p className="mt-0.5 text-[12px] text-ink-3">
                        Approval window{" "}
                        {row.expiresAt
                          ? `${pending ? "expires" : "closed"} ${utcStamp(row.expiresAt)}`
                          : "not issued"}
                        {" · "}
                        {row.challengeIssued ? "notice issued" : "no notice sent — resolve it here"}
                      </p>
                    </div>
                    <span className="font-mono text-[10px] break-all text-ink-3" title={row.requestId}>
                      {row.requestId.slice(0, 8)}…
                    </span>
                  </div>

                  <p className="mt-2 text-[12px] leading-relaxed text-ink-3">
                    {row.argumentKeys.length > 0
                      ? `Fields: ${row.argumentKeys.join(", ")}`
                      : "No argument fields recorded."}
                  </p>

                  <p className={`mt-2 text-[12px] leading-relaxed ${row.errorDetail ? "text-clay-800" : "text-ink-2"}`}>
                    {requestOutcome(row)}
                  </p>

                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
                    <Link href={`/tool-approvals/${row.requestId}`} className="btn btn-sm btn-outline">
                      <FileText size={13} aria-hidden="true" />
                      {pending ? "Review request" : "View request"}
                    </Link>
                    <span className="text-[11px] text-ink-3">
                      {pending
                        ? "Opening changes nothing; confirm on the review page."
                        : "This request has been resolved."}
                    </span>
                  </div>
                </article>
              </li>
            );
          })}
        </ul>
      )}

      <details className="card mt-4 p-4">
        <summary className="cursor-pointer text-[13px] font-semibold">Harness configuration</summary>
        <ul className="mt-3 grid gap-1 text-[12px] text-ink-2 sm:grid-cols-2">
          {flagLines.map((line) => (
            <li key={line.label}>
              <span className={`font-semibold ${line.on ? "text-mint-700" : "text-clay-800"}`}>
                {line.on ? "on" : "off"}
              </span>{" "}
              {line.label}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[12px] text-ink-3">
          Flags and secrets are read from the server environment on every request. This list shows
          whether each is configured, never a value.
        </p>
      </details>
    </div>
  );
}
