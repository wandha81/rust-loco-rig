/**
 * The refusal order of a direct (CEO console) tool run, as a pure decision.
 *
 * Order is the contract: a non-principal is refused before the console switch, the switch before
 * the harness, the harness before registration, and registration before the allowlist. The caller
 * supplies the facts (it owns the reads); this module only decides which refusal applies first.
 * No I/O, no environment reads, no infrastructure imports.
 */
export type DirectRunRefusal =
  | "not_principal"
  | "console_disabled"
  | "harness_off"
  | "not_registered"
  | "not_allowlisted";

export interface DirectRunGateFacts {
  readonly isPrincipal: boolean;
  readonly consoleEnabled: boolean;
  readonly harnessEnabled: boolean;
  readonly registered: boolean;
  /** Only meaningful when `registered` is true. */
  readonly allowlisted: boolean;
}

/** The first refusal that applies, or `null` when the run may be submitted. */
export function directRunRefusal(facts: DirectRunGateFacts): DirectRunRefusal | null {
  if (!facts.isPrincipal) return "not_principal";
  if (!facts.consoleEnabled) return "console_disabled";
  if (!facts.harnessEnabled) return "harness_off";
  if (!facts.registered) return "not_registered";
  if (!facts.allowlisted) return "not_allowlisted";
  return null;
}
