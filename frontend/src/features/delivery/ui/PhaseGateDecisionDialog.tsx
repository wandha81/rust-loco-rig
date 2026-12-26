"use client";

import { HitlDialog } from "@/features/approvals/ui/HitlDialog";
import { shortDigest } from "./phase-gate-helpers";
import type { PhaseGatePanelModel } from "./use-phase-gate-panel";

/**
 The record/revoke gate-decision dialog.
 */
export function PhaseGateDecisionDialog({ panel }: { panel: PhaseGatePanelModel }) {
  const { dossier, busy, reviewerId, setReviewerId, reason, setReason, expiry, setExpiry, message, decisionOpen, setDecisionOpen, decide, revokeDecision, phaseName, reviewers } = panel;
  return (
    <HitlDialog
      open={decisionOpen}
      onClose={() => setDecisionOpen(false)}
      title={`Record ${phaseName} gate decision`}
      description="The decision is bound to the current deterministic evidence digest. Closing this dialog records nothing."
      size="md"
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setDecisionOpen(false)}>
            Cancel
          </button>
          {dossier?.human.decisionId !== null && dossier?.human.status === "approved" && (
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void revokeDecision()}>
              Revoke decision
            </button>
          )}
          <button
            type="button"
            className="btn btn-outline btn-sm"
            disabled={busy}
            onClick={async () => {
              if (await decide("rejected")) setDecisionOpen(false);
            }}
          >
            Record rejection
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={busy}
            onClick={async () => {
              if (await decide("approved")) setDecisionOpen(false);
            }}
          >
            Record approval
          </button>
        </div>
      }
    >
      {message && (
        <p
          role={message.tone === "error" ? "alert" : "status"}
          className={`mb-2 text-[12px] font-medium ${message.tone === "error" ? "text-clay-800" : "text-mint-800"}`}
        >
          {message.text}
        </p>
      )}
      <div className="space-y-3">
        <label className="block text-[12px]">
          Independent reviewer (required for approval)
          <select className="field mt-1" value={reviewerId} onChange={(event) => setReviewerId(event.target.value)}>
            <option value="">Select a project member</option>
            {reviewers.map((reviewer) => (
              <option key={reviewer.id} value={reviewer.id}>{reviewer.name}</option>
            ))}
          </select>
        </label>
        <label className="block text-[12px]">
          Reason
          <textarea className="field mt-1 min-h-16" value={reason} maxLength={1000} onChange={(event) => setReason(event.target.value)} />
        </label>
        <label className="block text-[12px]">
          Expiry (optional for a decision)
          <input className="field mt-1" type="datetime-local" value={expiry} onChange={(event) => setExpiry(event.target.value)} />
        </label>
        {dossier && (
          <p className="font-mono text-[11px] text-ink-3">
            evidence {shortDigest(dossier.deterministic.evidenceDigest)} · {dossier.deterministic.method}
          </p>
        )}
      </div>
    </HitlDialog>
  );
}
