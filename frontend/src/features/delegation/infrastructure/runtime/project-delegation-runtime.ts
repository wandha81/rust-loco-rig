import type { DeliveryMode } from "../../domain/lifecycle";
import { PROJECT_DELEGATION_PRIORITY1_WORKFLOW_SLUG } from "@/features/workflows";
import { UNIFIED_DELEGATION_OTEL } from "@/features/workflows";

/** Runtime profiles are code-owned; React Flow node labels and edges are never compiled. */
export type ProjectDelegationRuntimeProfile = "kickoff" | "not_configured";

export interface ProjectDelegationRuntimeSelection {
  profile: ProjectDelegationRuntimeProfile;
  reason: "supported_profile" | "unsupported_workflow";
  deliveryMode: DeliveryMode;
}

// Every seeded delegation template is kickoff-executable: loadPlan turns its agent
// nodes into planning steps, identically for SDLC, Priority-1 and Unified alike.
const SUPPORTED_KICKOFF_WORKFLOWS = new Set([
  "project-delegation-kickoff",
  "sdlc-seven-phase-workflow",
  PROJECT_DELEGATION_PRIORITY1_WORKFLOW_SLUG,
  UNIFIED_DELEGATION_OTEL.slug,
]);

/**
 * Resolve an executable profile from the snapshotted workflow identity and explicit mode.
 * The definition graph itself remains display/planning data: its agent nodes become kickoff
 * steps, but diagram-only execution claims (sandboxes, external integrations) are never
 * compiled. Unknown, custom or imported workflows fail closed instead of inheriting the
 * kickoff graph.
 */
export function selectProjectDelegationRuntime(
  workflowSlug: string | null,
  deliveryMode: DeliveryMode,
): ProjectDelegationRuntimeSelection {
  if (workflowSlug && SUPPORTED_KICKOFF_WORKFLOWS.has(workflowSlug)) {
    return { profile: "kickoff", reason: "supported_profile", deliveryMode };
  }
  return { profile: "not_configured", reason: "unsupported_workflow", deliveryMode };
}
