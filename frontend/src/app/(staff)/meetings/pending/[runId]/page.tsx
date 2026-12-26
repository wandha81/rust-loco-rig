import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/ui";
import { requireStaffAccess } from "@/features/identity";
import { MeetingPendingCard } from "@/features/meetings/ui/MeetingComposer";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Meeting confirmation" };

/**
 * The inbox destination for a paused supervisor meeting. The card reads the pending draft from
 * the resume API and queues the operator's decision for the durable worker.
 */
export default async function MeetingPendingPage({
  params,
}: {
  params: Promise<{ runId: string }>;
}) {
  const { runId } = await params;
  await requireStaffAccess({ next: `/meetings/pending/${encodeURIComponent(runId)}` });

  return (
    <div className="mx-auto w-full max-w-[760px] px-4 py-8 sm:px-8 lg:py-12">
      <div className="flex flex-wrap items-center gap-3 text-[12px] font-semibold text-ink-2">
        <Link href="/meetings" className="inline-flex items-center gap-1 hover:text-ink">
          <ArrowLeft size={13} aria-hidden="true" /> All meetings
        </Link>
        <Link href="/" className="hover:text-ink">
          Back to the office
        </Link>
      </div>
      <div className="mt-2">
        <PageHeader eyebrow="Meeting" title="Confirm the draft">
          The supervisor finished a draft. Approve it to hold the meeting, ask for a deeper dive into a
          raised subject, or stop it. The decision is applied by the durable worker.
        </PageHeader>
      </div>
      <div className="mt-4">
        <MeetingPendingCard runId={runId} />
      </div>
    </div>
  );
}
