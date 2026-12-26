"use client";

import type { ProjectDelegationBriefDTO } from "../domain/delegation-dto";
import type { DelegationPhase } from "../domain/lifecycle";
import {
  ProjectLifecycleGateActions,
  StartProjectLifecycleButton,
} from "@/features/delegation/ui/ProjectLifecycleGateActions";

/**
 * Lifecycle gate fields ride along on the cockpit brief at runtime only — the shared
 * `ProjectDelegationBriefDTO` in the delegation domain is intentionally narrow, so this component
 * narrows them with a local cast instead of widening the DTO.
 */
type LifecycleRun = ProjectDelegationBriefDTO & {
  lifecycleStatus?: string | null;
  lifecyclePhase?: string | null;
  lifecycleGateVersion?: number | null;
};

/**
 * The unified-graph HITL gate where the one-click Play run stops (auto-chain: kickoff
 * approved → PH lifecycle started → Gate 1 interrupt). Rendered inside the LangGraph
 * execution cockpit on the project page, reusing the same decision widget the
 * delegations list uses: approve / revise / hold / reject with the phase review
 * checklist.
 */
export function CockpitLifecycleGate({ run }: { run: ProjectDelegationBriefDTO }) {
  const lifecycle = run as LifecycleRun;
  const status = lifecycle.lifecycleStatus ?? "not_started";
  const phase = lifecycle.lifecyclePhase as DelegationPhase | null;
  const gateVersion = lifecycle.lifecycleGateVersion;

  if ((status === "awaiting_gate" || status === "held") && phase && gateVersion) {
    return (
      <div
        className="rounded-2xl border-2 border-mint-300 bg-mint-100/50 p-4"
        role="region"
        aria-label="Lifecycle gate decision"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[13px] font-semibold text-ink">
            <span className="rounded-full bg-mint-100 px-2 py-0.5 font-mono text-[11px] font-bold text-mint-800">
              {status === "held" ? "Gate held" : "Gate HITL"} · {phase}
            </span>
            <span className="ml-2 text-[12px] font-medium text-ink-2">
              {status === "held"
                ? "This phase is on hold; record a remediation decision to continue."
                : "The unified run stopped here for your decision."}
            </span>
          </p>
          <span className="font-mono text-[10px] text-ink-3">gate v{gateVersion}</span>
        </div>
        <ProjectLifecycleGateActions
          runId={run.runId}
          phase={phase}
          gateVersion={gateVersion}
          held={status === "held"}
        />
      </div>
    );
  }

  // Fallback when the auto-chain could not start the lifecycle after approval: the
  // manual start button remains available in the cockpit.
  if (status === "not_started" && run.status === "approved") {
    return (
      <div
        className="rounded-2xl border border-line bg-paper p-4"
        role="region"
        aria-label="Lifecycle gate decision"
      >
        <p className="mb-2 text-[12px] font-medium text-ink-2">
          Kickoff approved — the PH lifecycle has not started yet.
        </p>
        <StartProjectLifecycleButton runId={run.runId} />
      </div>
    );
  }

  return null;
}
