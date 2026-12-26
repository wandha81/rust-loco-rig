import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarClock, FileText, Landmark, ShieldCheck, Users } from "lucide-react";
import { Chip, PageHeader } from "@/components/ui";
import { LiveRefresh } from "@/components/ui";
import { MEETING_RUN_STATUS_META } from "@/features/meetings/ui/run-status";
import { requireStaffAccess } from "@/features/identity";
import { getMeetingById } from "@/features/meetings/server/read-actions";;
import { agentRosterRepository } from "@/features/agents";
import { rankLabel } from "@/shared/rank";;
import { meetingHitlExpired } from "@/features/meetings/domain/meeting";
import { getMeetingRunByRunId } from "@/features/meetings/infrastructure/runtime-store";
import type { MeetingRunStatus } from "@/features/meetings/domain/meeting";
import type { MeetingLine } from "@/shared/meeting";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Meeting transcript" };

const KIND_LABEL: Record<string, string> = {
  smallTalk: "Small talk",
  discussion: "Discussion",
  summon: "Urgent meeting",
};

function utcStamp(value: Date | null): string {
  return value ? `${value.toISOString().slice(0, 16).replace("T", " ")} UTC` : "—";
}

/**
 * A read-only permalink for one durable meeting run.
 *
 * The queue (`/meetings`) is a working list: its transcript section is labelled "draft" and
 * the row can scroll out of the capped list. This page is the stable destination for a run,
 * whether it is still waiting for a decision or has already been approved. For an approved
 * run it renders the committed `meetings` transcript (the canonical, full multi-round A2A
 * record) and falls back to the run's own copy if the meeting row is gone.
 */
export default async function MeetingRunPage({
  params,
}: {
  params: Promise<{ runId: string }>;
}) {
  await requireStaffAccess();
  const { runId } = await params;
  const run = await getMeetingRunByRunId(runId.slice(0, 128));
  if (!run) notFound();

  const [agents, meeting] = await Promise.all([
    agentRosterRepository.listRoster(),
    run.meetingId === null ? null : getMeetingById(run.meetingId),
  ]);
  const transcript: MeetingLine[] = meeting && meeting.transcript.length > 0 ? meeting.transcript : run.draftTranscript;

  const expired = (run.status === "awaiting_human" || run.status === "queued") && meetingHitlExpired(run.expiresAt);
  const effectiveStatus: MeetingRunStatus = expired ? "expired" : run.status;
  const meta = MEETING_RUN_STATUS_META[effectiveStatus];

  const participants = run.participantIds
    .map((id) => agents.find((agent) => agent.id === id))
    .filter((agent): agent is NonNullable<typeof agent> => Boolean(agent));

  return (
    <div className="mx-auto w-full max-w-[880px] px-4 py-8 sm:px-8 lg:py-12">
      <div className="flex flex-wrap items-center gap-3 text-[12px] font-semibold text-ink-2">
        <Link href="/meetings" className="inline-flex items-center gap-1 hover:text-ink">
          <ArrowLeft size={13} aria-hidden="true" /> All meetings
        </Link>
        {effectiveStatus === "approved" && (
          <Link href="/organization" className="inline-flex items-center gap-1 hover:text-ink">
            <Landmark size={13} aria-hidden="true" /> Organization history
          </Link>
        )}
      </div>

      <div className="mt-2">
        <PageHeader
          eyebrow="Meeting run"
          title={meeting?.topic || KIND_LABEL[run.kind] || "Meeting transcript"}
          aside={<LiveRefresh intervalMs={20_000} />}
        >
          {effectiveStatus === "approved"
            ? "The approved meeting transcript. This is the record held in the workspace, including every supervisor round."
            : meta.hint}
        </PageHeader>
      </div>

      <section className="card mt-4 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Chip tone={meta.tone} dot={meta.dot}>
            {meta.label}
          </Chip>
          {meeting?.source === "model" && <Chip tone="lake">{meeting.sourceLabel}</Chip>}
          <span className="ml-auto font-mono text-[10px] break-all text-ink-3" title={run.runId}>
            {run.runId}
          </span>
        </div>

        <dl className="mt-3 grid gap-x-6 gap-y-2 text-[12px] sm:grid-cols-2">
          <div>
            <dt className="text-ink-3">Called by</dt>
            <dd className="font-medium text-ink">{run.callerName || "Unknown caller"}</dd>
          </div>
          <div>
            <dt className="text-ink-3">Kind</dt>
            <dd className="font-medium text-ink">{KIND_LABEL[run.kind] ?? run.kind}</dd>
          </div>
          <div>
            <dt className="text-ink-3">Room</dt>
            <dd className="font-medium text-ink">{meeting?.placeLabel || run.place}</dd>
          </div>
          <div>
            <dt className="text-ink-3">Requested</dt>
            <dd className="inline-flex items-center gap-1.5 font-medium text-ink">
              <CalendarClock size={12} aria-hidden="true" /> {utcStamp(run.createdAt)}
            </dd>
          </div>
          {run.completedAt && (
            <div>
              <dt className="text-ink-3">Completed</dt>
              <dd className="font-medium text-ink">{utcStamp(run.completedAt)}</dd>
            </div>
          )}
          {effectiveStatus === "awaiting_human" && (
            <div>
              <dt className="text-ink-3">Decision expires</dt>
              <dd className="font-medium text-ink">{utcStamp(run.expiresAt)}</dd>
            </div>
          )}
          {meeting && (
            <div>
              <dt className="text-ink-3">Workspace meeting</dt>
              <dd className="font-medium text-ink">#{meeting.id}</dd>
            </div>
          )}
        </dl>

        <div className="mt-3 flex items-start gap-2 border-t border-line pt-3">
          <Users size={13} className="mt-0.5 shrink-0 text-ink-3" aria-hidden="true" />
          <p className="text-[12px] text-ink-2">
            {participants.length > 0
              ? participants.map((agent) => `${agent.name} (${rankLabel(agent.rank)})`).join(", ")
              : "No participants were recorded."}
          </p>
        </div>
      </section>

      <section className="card mt-4 p-4">
        <h2 className="eyebrow">Agenda</h2>
        <p className="mt-1 text-[13px] leading-relaxed whitespace-pre-line text-ink-2">{run.agenda}</p>

        {run.subjects.length > 0 && (
          <div className="mt-3">
            <h2 className="eyebrow">Raised subjects</h2>
            <ul className="mt-1 list-inside list-disc text-[13px] text-ink-2">
              {run.subjects.map((subject) => (
                <li key={subject.key}>{subject.label}</li>
              ))}
            </ul>
          </div>
        )}

        {run.stopReason && <p className="mt-3 text-[12px] text-clay-800">{run.stopReason}</p>}
      </section>

      <section className="card mt-4 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="eyebrow">
            {effectiveStatus === "approved" ? "Transcript" : "Draft transcript"} · {transcript.length} turn
            {transcript.length === 1 ? "" : "s"}
          </h2>
          {effectiveStatus === "approved" && (
            <Chip tone="mint" dot>
              <ShieldCheck size={11} aria-hidden="true" className="mr-1 inline" />
              Approved
            </Chip>
          )}
        </div>

        {transcript.length > 0 ? (
          <ol className="mt-3 space-y-3">
            {transcript.map((line, index) => (
              <li key={`${line.agentId}-${index}`} className="text-[13px] leading-relaxed">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-ink">{line.name}</span>
                  <span className="rounded bg-surface px-1 py-0.5 text-[10px] font-semibold text-ink-3 ring-1 ring-line ring-inset">
                    {rankLabel(line.rank)}
                  </span>
                </div>
                <p className="mt-0.5 text-ink-2">{line.text}</p>
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-2 text-[13px] text-ink-2">No transcript has been recorded for this run yet.</p>
        )}
      </section>

      {effectiveStatus === "awaiting_human" && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Link href={`/meetings/pending/${run.runId}`} className="btn btn-sm btn-primary">
            <FileText size={13} aria-hidden="true" /> Review and decide
          </Link>
          <span className="text-[12px] text-ink-3">The draft is not held until a human approves it.</span>
        </div>
      )}
    </div>
  );
}
