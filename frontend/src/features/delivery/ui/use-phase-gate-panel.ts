"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { acceptPhaseRiskAction, getPhaseGateDossierAction, recordPhaseGateDecisionAction, revokePhaseGateDecisionAction, revokePhaseRiskAcceptanceAction } from "@/features/projects/server/actions";
import { type GateDossier } from "../server/gate-actions";
import { type GateFinding } from "../server/gate-actions";
import { type SdlcPhaseKey } from "@/shared/sdlc";
import { scopeForFinding, type ReviewerOption } from "./phase-gate-helpers";

export interface PhaseGatePanelProps {
  projectId: number;
  phase: SdlcPhaseKey;
  phaseName: string;
  canDecide: boolean;
  riskAcceptanceEnabled: boolean;
  reviewers: ReviewerOption[];
}

export type PhaseGatePanelModel = ReturnType<typeof usePhaseGatePanel>;

/**
 * PhaseGatePanel state: dossier loading, decision/risk dialog state,
 * and the record/revoke actions. Extracted verbatim (slice 4aq); JSX
 * lives in the gate sections.
 */
export function usePhaseGatePanel({ projectId, phase, phaseName, canDecide, riskAcceptanceEnabled, reviewers }: PhaseGatePanelProps) {
  const router = useRouter();
  const [dossier, setDossier] = useState<GateDossier | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [reviewerId, setReviewerId] = useState("");
  const [reason, setReason] = useState("");
  const [expiry, setExpiry] = useState("");
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [decisionOpen, setDecisionOpen] = useState(false);
  const [riskFinding, setRiskFinding] = useState<GateFinding | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await getPhaseGateDossierAction(projectId, phase);
      if (!result.ok) setMessage({ tone: "error", text: result.error });
      else setDossier(result.data);
    } catch {
      setMessage({ tone: "error", text: "The gate dossier could not be loaded. Check your connection and try again." });
    } finally {
      setLoading(false);
    }
  }, [projectId, phase]);

  useEffect(() => {
    // Defer the initial read so the effect does not synchronously set state.
    const timer = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const riskRows = useMemo(() => (dossier?.human.riskAcceptances ?? []) as {
    id: number;
    criterionId: string;
    verdict: string;
    expiresAt: string | null;
  }[], [dossier]);

  async function decide(decision: "approved" | "rejected"): Promise<boolean> {
    if (!dossier) return false;
    if (!reason.trim()) {
      setMessage({ tone: "error", text: "A bounded reason is required." });
      return false;
    }
    if (decision === "approved" && !reviewerId) {
      setMessage({ tone: "error", text: "Select an independent reviewer before approving." });
      return false;
    }
    setBusy(true);
    setMessage(null);
    try {
      const result = await recordPhaseGateDecisionAction({
        projectId,
        phase,
        decision,
        evidenceDigest: dossier.deterministic.evidenceDigest,
        reviewerAgentId: decision === "approved" ? Number(reviewerId) : null,
        reason,
        expiresAt: expiry ? new Date(expiry).toISOString() : null,
      });
      if (!result.ok) {
        setMessage({ tone: "error", text: result.error });
        return false;
      }
      setMessage({ tone: "ok", text: `Gate ${decision} recorded.` });
      setReason("");
      await load();
      router.refresh();
      return true;
    } catch {
      setMessage({ tone: "error", text: "The gate decision could not be recorded. Check your connection and try again." });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function revokeDecision() {
    if (!dossier?.human.decisionId) return;
    if (!reason.trim()) {
      setMessage({ tone: "error", text: "A bounded revocation reason is required." });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const result = await revokePhaseGateDecisionAction({ decisionId: dossier.human.decisionId, reason });
      if (!result.ok) setMessage({ tone: "error", text: result.error });
      else {
        setMessage({ tone: "ok", text: "Gate decision revoked." });
        setReason("");
        await load();
        router.refresh();
      }
    } catch {
      setMessage({ tone: "error", text: "The gate decision could not be revoked. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  async function acceptRisk(finding: GateFinding): Promise<boolean> {
    if (!dossier || !finding.verdict) return false;
    if (!reason.trim()) {
      setMessage({ tone: "error", text: "A bounded risk-acceptance reason is required." });
      return false;
    }
    if (!expiry) {
      setMessage({ tone: "error", text: "Risk acceptance requires a short expiry." });
      return false;
    }
    setBusy(true);
    setMessage(null);
    try {
      const result = await acceptPhaseRiskAction({
        projectId,
        phase,
        evidenceDigest: dossier.deterministic.evidenceDigest,
        criterionId: finding.criterionId,
        verdict: finding.verdict,
        scope: scopeForFinding(finding),
        reason,
        expiresAt: new Date(expiry).toISOString(),
      });
      if (!result.ok) {
        setMessage({ tone: "error", text: result.error });
        return false;
      }
      setMessage({ tone: "ok", text: "Bounded risk acceptance recorded." });
      setReason("");
      setExpiry("");
      await load();
      router.refresh();
      return true;
    } catch {
      setMessage({ tone: "error", text: "The risk acceptance could not be recorded. Check your connection and try again." });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function revokeRisk(acceptanceId: number) {
    if (!reason.trim()) {
      setMessage({ tone: "error", text: "A bounded revocation reason is required." });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const result = await revokePhaseRiskAcceptanceAction({ acceptanceId, reason });
      if (!result.ok) setMessage({ tone: "error", text: result.error });
      else {
        setMessage({ tone: "ok", text: "Risk acceptance revoked." });
        setReason("");
        await load();
        router.refresh();
      }
    } catch {
      setMessage({ tone: "error", text: "The risk acceptance could not be revoked. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  return {
    dossier, setDossier, loading, setLoading, busy, setBusy, reviewerId, setReviewerId, reason,
    setReason, expiry, setExpiry, message, setMessage, decisionOpen, setDecisionOpen,
    riskFinding, setRiskFinding, router, load, riskRows, decide, revokeDecision, acceptRisk,
    revokeRisk, projectId, phase, phaseName, canDecide, riskAcceptanceEnabled, reviewers,
  };
}
