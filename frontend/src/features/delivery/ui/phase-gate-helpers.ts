import type { GateFinding } from "../server/gate-actions";

/**
 * Shared leaves for the phase gate panel: reviewer/scope shapes, the
 * finding-to-risk-scope conversion, and digest shortening. Extracted
 * verbatim (slice 4aq).
 */
export type ReviewerOption = { id: number; name: string };

export type GateScopeInput = {
  linkIds: number[];
  runRefs: string[];
  artifactIds: number[];
  stateRefs: string[];
};

/** Convert a finding's bounded stable refs into the staff risk-scope shape. */
export function scopeForFinding(finding: GateFinding): GateScopeInput {
  const scope: GateScopeInput = { linkIds: [], runRefs: [], artifactIds: [], stateRefs: [] };
  for (const ref of finding.evidenceRefs) {
    if (ref.startsWith("verification-link:")) {
      const id = Number(ref.slice("verification-link:".length));
      if (Number.isSafeInteger(id) && id > 0) scope.linkIds.push(id);
    } else if (ref.startsWith("verification-run:")) {
      scope.runRefs.push(ref.slice("verification-run:".length));
    } else if (ref.startsWith("sdlc-artifact:")) {
      const id = Number(ref.slice("sdlc-artifact:".length));
      if (Number.isSafeInteger(id) && id > 0) scope.artifactIds.push(id);
    } else if (ref.startsWith("gate-state:")) {
      scope.stateRefs.push(ref.slice("gate-state:".length));
    }
  }
  return scope;
}

export const shortDigest = (digest: string) => `${digest.slice(0, 12)}…`;
