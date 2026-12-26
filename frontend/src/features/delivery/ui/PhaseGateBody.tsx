"use client";

import { shortDigest } from "./phase-gate-helpers";
import type { PhaseGatePanelModel } from "./use-phase-gate-panel";

/**
 The gate panel body: refresh header, status line, and the dossier findings.
 */
export function PhaseGateBody({ panel }: { panel: PhaseGatePanelModel }) {
  const { dossier, loading, busy, reason, message, setMessage, setDecisionOpen, setRiskFinding, load, riskRows, revokeDecision, revokeRisk, phase, canDecide, riskAcceptanceEnabled } = panel;
  return (
    <>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <p className="text-[12px] font-semibold tracking-wide text-ink-3 uppercase">Independent phase gate</p>
        <p className="text-[12px] text-ink-2">Human decision bound to current evidence. No model can approve, complete, or advance.</p>
      </div>
      <button type="button" className="btn btn-ghost btn-sm" disabled={loading || busy} onClick={() => void load()}>
        {loading ? "Loading…" : "Refresh"}
      </button>
    </div>

    {message && (
      <p role={message.tone === "error" ? "alert" : "status"} className={`mt-2 text-[12px] font-medium ${message.tone === "error" ? "text-clay-800" : "text-mint-800"}`}>
        {message.text}
      </p>
    )}

    {dossier && (
      <div className="mt-3 space-y-3">
        <div className="rounded-lg bg-surface p-2.5 text-[12px]">
          <p className="font-semibold">
            {dossier.deterministic.eligible ? "Deterministic evidence eligible" : "Deterministic evidence blocked"}
            {" · "}human decision: {dossier.human.status}
          </p>
          <p className="mt-1 font-mono text-[11px] text-ink-3">
            evidence {shortDigest(dossier.deterministic.evidenceDigest)} · {dossier.deterministic.method}
          </p>
        </div>

        {dossier.deterministic.blocking.length > 0 && (
          <ul className="space-y-2">
            {dossier.deterministic.blocking.map((finding) => (
              <li key={`${finding.criterionId}-${finding.verdict ?? "block"}`} className="rounded-lg border border-line p-2.5 text-[12px]">
                <p className="font-semibold">{finding.criterionId}{finding.verdict ? ` · ${finding.verdict}` : ""}</p>
                <p className="mt-1 text-ink-2">{finding.reason}</p>
                {canDecide && riskAcceptanceEnabled && finding.requiresHumanRiskAcceptance && finding.verdict && (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm mt-2"
                    disabled={busy}
                    onClick={() => {
                      setMessage(null);
                      setRiskFinding(finding);
                    }}
                  >
                    Accept this exact risk
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}

        <details className="rounded-lg ring-1 ring-line p-2.5">
          <summary className="cursor-pointer text-[12px] font-semibold">Advisory — not approval</summary>
          <ul className="mt-2 space-y-1 text-[12px] text-ink-2">
            {dossier.advisory.items.map((item, index) => (
              <li key={`${item.source}-${item.reportId ?? index}`}>- &quot;{item.body}&quot;</li>
            ))}
          </ul>
        </details>

        {riskRows.length > 0 && (
          <div className="rounded-lg ring-1 ring-line p-2.5 text-[12px]">
            <p className="font-semibold">Current risk acceptances</p>
            <ul className="mt-1 space-y-1">
              {riskRows.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center gap-2">
                  <span>{row.criterionId} · {row.verdict}</span>
                  {canDecide && riskAcceptanceEnabled && (
                    <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void revokeRisk(row.id)}>
                      Revoke
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {canDecide ? (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line p-2.5">
            <p className="text-[12px] font-semibold">Staff decision</p>
            <button
              type="button"
              className="btn btn-primary btn-sm ml-auto"
              disabled={busy}
              onClick={() => {
                setMessage(null);
                setDecisionOpen(true);
              }}
            >
              Open decision dialog
            </button>
            {dossier.human.decisionId !== null && dossier.human.status === "approved" && (
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void revokeDecision()}>
                Revoke decision
              </button>
            )}
          </div>
        ) : (
          <p className="text-[12px] text-ink-3">
            Sign in as IT Management to record a gate decision or risk acceptance. Demo mode has no human authority.
          </p>
        )}
      </div>
    )}
    </>
  );
}
