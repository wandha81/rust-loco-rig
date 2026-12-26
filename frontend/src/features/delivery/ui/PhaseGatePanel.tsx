"use client";

import { usePhaseGatePanel, type PhaseGatePanelProps } from "./use-phase-gate-panel";
import { PhaseGateBody } from "./PhaseGateBody";
import { PhaseGateDecisionDialog } from "./PhaseGateDecisionDialog";
import { PhaseGateRiskDialog } from "./PhaseGateRiskDialog";

export default function PhaseGatePanel(props: PhaseGatePanelProps) {
  const panel = usePhaseGatePanel(props);
  return (
    <section className="mt-3 rounded-xl border border-line bg-paper p-3" aria-label={`${panel.phaseName} independent phase gate`}>
      <PhaseGateBody panel={panel} />
      <PhaseGateDecisionDialog panel={panel} />
      <PhaseGateRiskDialog panel={panel} />
    </section>
  );
}
