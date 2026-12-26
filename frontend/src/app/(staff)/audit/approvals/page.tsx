import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/ui";
import { requireStaffAccess } from "@/features/identity";
import { ApprovalChannelEvents } from "@/features/audit/ui/ApprovalChannelEvents";
import { listRecentApprovalChannelEvents } from "@/features/approvals/infrastructure/channel-events";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Audit · approval requests" };

/**
 * Captured inbound approve/reject requests across both approval surfaces.
 *
 * The harness records are also shown beside their tool request; this page exists so the legacy
 * remote-approval boundary, which has no tool request page, is still inspectable.
 */
export default async function ApprovalChannelAuditPage() {
  await requireStaffAccess({ next: "/audit/approvals" });
  const events = await listRecentApprovalChannelEvents(200);

  return (
    <div className="mx-auto w-full max-w-[1080px] px-4 py-8 sm:px-8 lg:py-12">
      <Link href="/audit" className="inline-flex items-center gap-1 text-[12px] font-semibold text-ink-2 hover:text-ink">
        <ArrowLeft size={13} aria-hidden="true" /> Back to the audit log
      </Link>

      <div className="mt-2">
        <PageHeader eyebrow="Audit · approval requests" title="Captured approve/reject requests">
          The inbound Telegram callbacks and email/in-app decision requests recorded for the tool harness and the legacy
          remote-approval boundary. Headers and bodies are redacted and bounded at write time; the decision itself lives in
          its own append-only record.
        </PageHeader>
      </div>

      <div className="mt-4">
        <ApprovalChannelEvents
          events={events}
          title="Recent captured requests"
          empty="No approval request has been captured yet."
        />
      </div>
    </div>
  );
}
