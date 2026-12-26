"use client";

import { HitlDialog } from "@/features/approvals/ui/HitlDialog";
import type { PhaseGatePanelModel } from "./use-phase-gate-panel";

/**
 The risk-acceptance dialog for a disputed finding.
 */
export function PhaseGateRiskDialog({ panel }: { panel: PhaseGatePanelModel }) {
  const { busy, reason, setReason, expiry, setExpiry, message, riskFinding, setRiskFinding, acceptRisk } = panel;
  return (
    <HitlDialog
      open={riskFinding !== null}
      onClose={() => setRiskFinding(null)}
      title="Accept this exact risk"
      description="A bounded risk acceptance covers only the exact finding and expires. Closing this dialog records nothing."
      size="md"
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setRiskFinding(null)}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={busy || !riskFinding}
            onClick={async () => {
              if (riskFinding && (await acceptRisk(riskFinding))) setRiskFinding(null);
            }}
          >
            Accept risk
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
      {riskFinding && (
        <div className="space-y-3">
          <div className="rounded-lg bg-surface p-2.5 text-[12px]">
            <p className="font-semibold">
              {riskFinding.criterionId}
              {riskFinding.verdict ? ` · ${riskFinding.verdict}` : ""}
            </p>
            <p className="mt-1 text-ink-2">{riskFinding.reason}</p>
          </div>
          <label className="block text-[12px]">
            Reason
            <textarea className="field mt-1 min-h-16" value={reason} maxLength={1000} onChange={(event) => setReason(event.target.value)} />
          </label>
          <label className="block text-[12px]">
            Expiry (required)
            <input className="field mt-1" type="datetime-local" value={expiry} onChange={(event) => setExpiry(event.target.value)} />
          </label>
        </div>
      )}
    </HitlDialog>
  );
}
