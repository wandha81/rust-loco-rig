import type { Metadata } from "next";
import Link from "next/link";
import { FileText } from "lucide-react";
import { Chip, PageHeader } from "@/components/ui";
import { MeetingRunActions } from "@/features/meetings/ui/MeetingRunActions";
import { MEETING_RUN_STATUS_META as STATUS_META } from "@/features/meetings/ui/run-status";
import { LiveRefresh } from "@/components/ui";
import { requireStaffAccess } from "@/features/identity";
import { meetingHitlExpired } from "@/features/meetings/domain/meeting";
import { MEETING_RUN_STATUSES, type MeetingRunStatus } from "@/features/meetings/domain/meeting";
import { listMeetingRuns, meetingRunStatusCounts } from "@/features/meetings/infrastructure/runtime-store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Meetings" };

const KIND_LABEL: Record<string, string> = {
  smallTalk: "Small talk",
  discussion: "Discussion",
  summon: "Urgent meeting",
};

const FILTERS: Array<{ value: "" | MeetingRunStatus; label: string }> = [
  { value: "", label: "All" },
  { value: "awaiting_human", label: "Pending approval" },
  { value: "queued", label: "Queued" },
  { value: "running", label: "Running" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
  { value: "expired", label: "Expired" },
  { value: "failed", label: "Failed" },
];

function isStatus(value: string): value is MeetingRunStatus {
  return (MEETING_RUN_STATUSES as readonly string[]).includes(value);
}

function utcStamp(value: Date | null): string {
  return value ? `${value.toISOString().slice(0, 16).replace("T", " ")} UTC` : "—";
}

/** Read the clock outside the component body so the render stays a pure function of its inputs. */
function runIsExpired(expiresAt: Date): boolean {
  return meetingHitlExpired(expiresAt);
}

/** The durable meeting queue: every request, its current state, and the HITL actions. */
export default async function MeetingsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const access = await requireStaffAccess();

  if (access.mode === "demo") {
    return (
      <div className="mx-auto w-full max-w-[1080px] px-4 py-8 sm:px-8 lg:py-12">
        <PageHeader eyebrow="Meetings" title="Meeting requests">
          Meeting decisions require a real staff session. Approve, reject and deep-dive actions are
          unavailable in demo mode.
        </PageHeader>
        <p className="mt-4 rounded-xl bg-sun-100 px-3 py-2 text-[13px] font-medium text-sun-800">
          Authentication is disabled in this process. Sign in with the workspace account before
          reviewing or deciding any meeting request.
        </p>
      </div>
    );
  }

  const params = await searchParams;
  const requested = typeof params.status === "string" ? params.status : "";
  const status = isStatus(requested) ? requested : undefined;
  const [runs, counts] = await Promise.all([
    listMeetingRuns({ status, limit: 100 }),
    meetingRunStatusCounts(),
  ]);
  const total = MEETING_RUN_STATUSES.reduce((sum, key) => sum + counts[key], 0);

  return (
    <div className="mx-auto w-full max-w-[1080px] px-4 py-8 sm:px-8 lg:py-12">
      <PageHeader
        eyebrow="Meetings"
        title="Meeting requests"
        aside={
          <div className="flex flex-wrap items-center gap-2">
            <LiveRefresh intervalMs={15_000} />
            <Link href="/tool-approvals" className="btn btn-sm btn-outline">
              Tool approvals
            </Link>
          </div>
        }
      >
        Every supervisor-driven meeting run and its queue state. A pending draft can be approved
        or rejected here; use the review page when you need the full transcript or a deeper dive.
        Decisions are queued for the durable meeting worker, which holds or closes the run.
      </PageHeader>

      <nav aria-label="Filter meetings by status" className="mt-4 flex flex-wrap gap-1.5">
        {FILTERS.map((filter) => {
          const active = status === (filter.value || undefined);
          const count = filter.value ? counts[filter.value] : total;
          return (
            <Link
              key={filter.value || "all"}
              href={filter.value ? `/meetings?status=${filter.value}` : "/meetings"}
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
        {runs.length === 1 ? "1 run" : `${runs.length} runs`} in this view
        {status ? ` · filtered to ${STATUS_META[status].label.toLowerCase()}` : " · newest first"}
      </p>

      {runs.length === 0 ? (
        <p className="mt-3 rounded-xl border border-dashed border-line-2 p-6 text-center text-[13px] text-ink-2">
          No meeting runs match this filter.
        </p>
      ) : (
        <ul className="mt-3 space-y-3">
          {runs.map((run) => {
            const expired = (run.status === "awaiting_human" || run.status === "queued") && runIsExpired(run.expiresAt);
            const effectiveStatus: MeetingRunStatus = expired ? "expired" : run.status;
            const meta = STATUS_META[effectiveStatus];
            return (
              <li key={run.runId}>
                <article className="card p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-[15px] font-semibold">
                          {run.callerName || "Unknown caller"} · {KIND_LABEL[run.kind] ?? run.kind}
                        </h2>
                        <Chip tone={meta.tone} dot={meta.dot}>
                          {meta.label}
                        </Chip>
                      </div>
                      <p className="mt-1 text-[12px] text-ink-3">
                        Requested {utcStamp(run.createdAt)} · {run.participantIds.length} participant
                        {run.participantIds.length === 1 ? "" : "s"} · room “{run.place}” · expires{" "}
                        {utcStamp(run.expiresAt)}
                      </p>
                    </div>
                    <span className="font-mono text-[10px] break-all text-ink-3" title={run.runId}>
                      {run.runId.slice(0, 8)}…
                    </span>
                  </div>

                  <p className="mt-2 text-[13px] leading-relaxed text-ink-2">{run.agenda}</p>

                  {run.subjects.length > 0 && (
                    <p className="mt-2 text-[11px] leading-relaxed text-ink-3">
                      Raised subjects: {run.subjects.map((subject) => subject.label).join(", ")}
                    </p>
                  )}

                  {run.draftTranscript.length > 0 && (
                    <details className="mt-3 rounded-xl border border-line bg-paper/60 px-3 py-2">
                      <summary className="cursor-pointer text-[12px] font-semibold text-ink-2">
                        Draft transcript · {run.draftTranscript.length} turn
                        {run.draftTranscript.length === 1 ? "" : "s"}
                      </summary>
                      <ul className="thin-scroll mt-2 max-h-72 space-y-2 overflow-y-auto pr-1">
                        {run.draftTranscript.map((line, index) => (
                          <li key={`${line.agentId}-${index}`} className="text-[12px] leading-relaxed">
                            <span className="font-semibold">{line.name}</span>{" "}
                            <span className="text-ink-3">· {line.rank}</span>
                            <span className="block text-ink-2">{line.text}</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}

                  {run.stopReason && (
                    <p className="mt-2 text-[12px] text-clay-800">{run.stopReason}</p>
                  )}

                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
                    {effectiveStatus === "awaiting_human" ? (
                      <Link href={`/meetings/pending/${run.runId}`} className="btn btn-sm btn-outline">
                        <FileText size={13} aria-hidden="true" />
                        Review draft
                      </Link>
                    ) : (
                      <Link href={`/meetings/${run.runId}`} className="btn btn-sm btn-outline">
                        <FileText size={13} aria-hidden="true" />
                        {effectiveStatus === "approved" ? "View transcript" : "View run"}
                      </Link>
                    )}
                    <MeetingRunActions key={`${run.runId}-${effectiveStatus}`} runId={run.runId} status={effectiveStatus} />
                    <span className="text-[11px] text-ink-3">{meta.hint}</span>
                  </div>
                </article>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
