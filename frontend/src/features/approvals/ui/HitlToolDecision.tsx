"use client";

import Link from "next/link";
import { Check, X } from "lucide-react";
import { type HitlToolItem } from "@/features/approvals";
import { shortStamp, ageLabel } from "./hitl-center-helpers";

/**
 The tool-approval decision form inside the HITL dialog.
 */
export function ToolDecision({
  item,
  busy,
  onDecide,
}: {
  item: HitlToolItem;
  busy: boolean;
  onDecide: (decision: "approved" | "rejected") => void;
}) {
  return (
    <div className="space-y-3">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">Tool approval</p>
        <h3 className="mt-1 font-display text-lg font-bold tracking-tight">{item.title}</h3>
        <p className="mt-1 text-[12px] text-ink-2">{item.subtitle}</p>
        <p className="mt-1 text-[11px] text-ink-3">
          {ageLabel(item.createdAt)} · expires {shortStamp(item.expiresAt)} ·{" "}
          {item.challengeIssued ? "approval notice issued" : "no notice sent — resolve it here"}
        </p>
      </div>

      <div className="rounded-lg bg-surface p-2.5">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">Bound arguments</p>
        <p className="mt-1 text-[13px] leading-relaxed text-ink-2">{item.detail}</p>
      </div>

      <p className="text-[11px] leading-relaxed text-ink-3">
        Approving runs the tool at most once. A decision is final for this request.
      </p>

      <div className="flex flex-wrap gap-2 border-t border-line pt-3">
        <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => onDecide("approved")}>
          <Check size={14} aria-hidden="true" /> {busy ? "Recording…" : "Approve and run once"}
        </button>
        <button type="button" className="btn btn-sm btn-outline" disabled={busy} onClick={() => onDecide("rejected")}>
          <X size={14} aria-hidden="true" /> Reject
        </button>
        <Link href={`/tool-approvals/${item.id}`} className="btn btn-sm btn-ghost ml-auto">
          Full review
        </Link>
      </div>
    </div>
  );
}
