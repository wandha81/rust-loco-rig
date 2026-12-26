/**
 * Phase-gate feature flags.
 *
 * Exact-literal matching only: only the string "true" enables a flag. The
 * risk-acceptance sub-gate is effective only when phase gates are enabled.
 * Delegation remains independent for deterministic/local work; reviewer
 * resolution additionally requires its own master gate.
 *
 * The default reads are literal environment reads so the env-example
 * gate can see them. Tests may pass an explicit environment object.
 */
import { envIsLiteral } from "@/platform/config/env";

export function phaseGatesEnabled(env?: NodeJS.ProcessEnv): boolean {
  if (env) return env.SDLC_PHASE_GATES_ENABLED === "true";
  return envIsLiteral("SDLC_PHASE_GATES_ENABLED", "true");
}

export function riskAcceptanceEnabled(env?: NodeJS.ProcessEnv): boolean {
  if (env) return phaseGatesEnabled(env) && env.SDLC_RISK_ACCEPTANCE_ENABLED === "true";
  return phaseGatesEnabled() && envIsLiteral("SDLC_RISK_ACCEPTANCE_ENABLED", "true");
}

/** Reviewer resolution requires delegation; local/advisory work does not. */
export function gateReviewerResolutionEnabled(env?: NodeJS.ProcessEnv): boolean {
  if (env) return phaseGatesEnabled(env) && env.SDLC_DELEGATION_ENABLED === "true";
  return phaseGatesEnabled() && envIsLiteral("SDLC_DELEGATION_ENABLED", "true");
}

/** Master delegation gate remains independent of phase gates. */
export function gateDelegationEnabled(env?: NodeJS.ProcessEnv): boolean {
  if (env) return env.SDLC_DELEGATION_ENABLED === "true";
  return envIsLiteral("SDLC_DELEGATION_ENABLED", "true");
}
