import "server-only";

/**
 * Delegation master gate for DB-verified child identities and rank-filtered context.
 *
 * Same literal convention as the `SDLC_VFS_*` gates in `composite-backend.ts`: only the
 * exact string `true` enables the gate. Every other value — `1`, `True`, `TRUE`,
 * `" true "`, empty, absent — leaves it off, so a misconfigured deployment fails closed.
 * Each delegated surface also has its own exact-literal gate; no surface is enabled here
 * alone. DeepAgents report reviews additionally require a real authenticated session.
 */
export function delegationEnabled(): boolean {
  return process.env.SDLC_DELEGATION_ENABLED === "true";
}

/**
 * Phase 3 CR-3B (issue #20), WP-B2: the per-surface fan-out gate for meetings.
 *
 * Decision **D-B6** (2026-12-02) unblocked this surface: a meeting fans out when, and only when,
 * every attendee is an active member of exactly one common active project, so each child can be
 * re-verified against `project_members`. With no unique common project the gate changes nothing —
 * the deterministic `localDiscussion` transcript is kept. Same exact-literal convention as every
 * other gate: only the string `true` enables it, and the master gate must also be `true`.
 */
export function fanoutMeetingsEnabled(): boolean {
  return process.env.SDLC_FANOUT_MEETINGS_ENABLED === "true";
}

/**
 * Phase 3 CR-3B (issue #20): the per-surface fan-out gate for phase artifacts.
 *
 * Same literal convention as the master gate above and the `SDLC_VFS_*` gates: only the exact
 * string `true` enables the surface. A surface gate alone does nothing — every dispatch first
 * checks `SDLC_DELEGATION_ENABLED` and returns a typed `disabled` refusal before any database
 * read, so a half-configured deployment fails closed and visibly (plan finding P-18).
 *
 */
export function fanoutPhaseArtifactsEnabled(): boolean {
  return process.env.SDLC_FANOUT_PHASE_ARTIFACTS_ENABLED === "true";
}

/**
 * Phase 4 DeepAgents report-review gate. The report runtime is admitted only when its own
 * exact-literal surface flag and the existing delegation master flag are both enabled. The
 * authenticated action also requires a real session; demo mode never creates a run binding.
 */
export function deepagentReportsEnabled(): boolean {
  return process.env.SDLC_DEEPAGENTS_REPORTS_ENABLED === "true" && delegationEnabled();
}

/** Durable phase-review worker gate; all existing gates retain their original semantics. */
export function deepagentDurableReportsEnabled(): boolean {
  return process.env.SDLC_DEEPAGENTS_DURABLE_REPORTS_ENABLED === "true"
    && deepagentReportsEnabled();
}
