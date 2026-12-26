export const DELEGATION_PHASES = ["PH01", "PH02", "PH03", "PH04", "PH05", "PH06", "PH07", "PH08"] as const;
export type DelegationPhase = (typeof DELEGATION_PHASES)[number];
export type DeliveryMode = "NEW" | "ENHANCEMENT" | "BUG_FIX";
const ROUTES: Readonly<Record<DeliveryMode, readonly DelegationPhase[]>> = {
  NEW: DELEGATION_PHASES,
  ENHANCEMENT: ["PH01", "PH02", "PH03", "PH04", "PH05", "PH06", "PH08"],
  BUG_FIX: ["PH01", "PH02", "PH04", "PH05", "PH06", "PH07", "PH08"],
};
export function lifecycleRouteFor(mode: DeliveryMode): DelegationPhase[] { return [...ROUTES[mode]]; }

export type LifecycleGateDecision = "APPROVE" | "REVISE" | "HOLD" | "REJECT" | "CANCEL";
export type LifecycleRunStatus = "not_started" | "awaiting_gate" | "completed" | "held" | "rejected" | "cancelled";
export interface LifecycleProgress {
  status: LifecycleRunStatus;
  route: readonly DelegationPhase[];
  phase: DelegationPhase | null;
  gateVersion: number;
  visits: number;
  revisions: number;
}
export type LifecycleTransition =
  | { ok: true; progress: LifecycleProgress }
  | { ok: false; reason: "invalid_route" | "stale_gate" | "invalid_decision" | "visit_limit" | "evidence_not_configured" };

export const LIFECYCLE_LIMITS = Object.freeze({ maxVisits: 32, maxRevisionsPerPhase: 2 });

export function beginLifecycle(mode: DeliveryMode): LifecycleProgress {
  const route = lifecycleRouteFor(mode);
  return { status: "awaiting_gate", route, phase: route[0] ?? null, gateVersion: 1, visits: 1, revisions: 0 };
}

/** A gate approval advances one phase; it never claims the phase's external evidence ran. */
export function transitionLifecycleGate(input: {
  mode: DeliveryMode;
  current: LifecycleProgress;
  expectedPhase: unknown;
  expectedVersion: unknown;
  decision: unknown;
  evidenceReviewed?: boolean;
}): LifecycleTransition {
  const route = lifecycleRouteFor(input.mode);
  const current = input.current;
  if (JSON.stringify(current.route) !== JSON.stringify(route) || !current.phase || !route.includes(current.phase)) {
    return { ok: false, reason: "invalid_route" };
  }
  if (current.status !== "awaiting_gate" || input.expectedPhase !== current.phase || input.expectedVersion !== current.gateVersion) {
    return { ok: false, reason: "stale_gate" };
  }
  if (!["APPROVE", "REVISE", "HOLD", "REJECT", "CANCEL"].includes(String(input.decision))) {
    return { ok: false, reason: "invalid_decision" };
  }
  const decision = input.decision as LifecycleGateDecision;
  // An approval can advance only after the server has validated the phase's human-reviewed
  // checklist and reference contract. This boolean is never supplied by the browser directly.
  if (decision === "APPROVE" && input.evidenceReviewed !== true) return { ok: false, reason: "evidence_not_configured" };
  if (decision === "HOLD" || decision === "REJECT" || decision === "CANCEL") {
    const status = decision === "HOLD" ? "held" : decision === "REJECT" ? "rejected" : "cancelled";
    return { ok: true, progress: { ...current, status, gateVersion: current.gateVersion + 1 } };
  }
  if (current.visits >= LIFECYCLE_LIMITS.maxVisits) return { ok: false, reason: "visit_limit" };
  if (decision === "REVISE") {
    if (current.revisions >= LIFECYCLE_LIMITS.maxRevisionsPerPhase) {
      return { ok: true, progress: { ...current, status: "held", gateVersion: current.gateVersion + 1 } };
    }
    return { ok: true, progress: {
      ...current, gateVersion: current.gateVersion + 1, visits: current.visits + 1, revisions: current.revisions + 1,
    } };
  }
  const nextIndex = route.indexOf(current.phase) + 1;
  const next = route[nextIndex] ?? null;
  return { ok: true, progress: {
    ...current,
    status: next ? "awaiting_gate" : "completed",
    phase: next,
    gateVersion: current.gateVersion + 1,
    visits: current.visits + (next ? 1 : 0),
    revisions: 0,
  } };
}

export function isDeliveryMode(value: unknown): value is DeliveryMode {
  return value === "NEW" || value === "ENHANCEMENT" || value === "BUG_FIX";
}

export function persistedLifecycleRoute(serialized: string, mode: DeliveryMode): DelegationPhase[] {
  try {
    const parsed: unknown = JSON.parse(serialized);
    return validateLifecycleRoute(parsed, mode) ? parsed : lifecycleRouteFor(mode);
  } catch {
    return lifecycleRouteFor(mode);
  }
}

export function validateLifecycleRoute(value: unknown, mode: DeliveryMode): value is DelegationPhase[] {
  if (!Array.isArray(value) || value.length > DELEGATION_PHASES.length || value.length === 0) return false;
  if (!value.every((phase): phase is DelegationPhase => DELEGATION_PHASES.includes(phase))) return false;
  // A persisted route must match the deterministic policy exactly; it is a resume snapshot,
  // not an input mechanism for injecting arbitrary executable branches.
  return JSON.stringify(value) === JSON.stringify(ROUTES[mode]);
}
