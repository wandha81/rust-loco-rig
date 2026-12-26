import "server-only";

/**
 * Cross-feature seam for phase artifact generation (projects phase
 * services consume them here); the writers stay in
 * `infrastructure/sdlc-reports`.
 */
export { generatePhaseArtifacts } from "../infrastructure/sdlc-reports";
export type { PhaseArtifactProject, PhaseArtifactWorkspace } from "../infrastructure/sdlc-reports";
