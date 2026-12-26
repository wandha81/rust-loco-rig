import type { ActionResult } from "@/shared/result";

export type CleanStartScope = "clean_projects" | "clean_enterprise";

export interface CleanStartDeps {
  /** The shared pure validator; null for an unsupported scope or a wrong confirmation phrase. */
  validate(input: unknown): { scope: CleanStartScope } | null;
  /** The bot whose row is both owner and CEO, read from a fresh workspace. */
  ownerCeo(): Promise<{ id: number; name: string } | null>;
  /** The one-transaction transition; it re-checks the owner-CEO inside the transaction. */
  execute(scope: CleanStartScope): Promise<void>;
  /** Drops the memoized seed/read caches after a successful transition. */
  afterStart(): void;
}

export const CLEAN_START_INPUT_REFUSAL = 'Enter "CLEAN START" and choose a supported clean-start scope.';
export const CLEAN_START_OWNER_REFUSAL =
  "Only the workspace owner-CEO can start a clean enterprise; a CEO-ranked non-owner does not qualify.";

/**
 * Explicit owner-CEO-only transition from the seeded demo into a clean enterprise. The
 * confirmation is checked before the owner read, and a failure inside the transition surfaces
 * its own message (for example "There is nothing left to clean in that scope.").
 */
export async function startCleanEnterprise(input: unknown, deps: CleanStartDeps): Promise<ActionResult> {
  const validated = deps.validate(input);
  if (!validated) return { ok: false, error: CLEAN_START_INPUT_REFUSAL };

  const owner = await deps.ownerCeo();
  if (!owner) return { ok: false, error: CLEAN_START_OWNER_REFUSAL };

  try {
    await deps.execute(validated.scope);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Clean start could not be completed." };
  }

  deps.afterStart();
  return { ok: true, data: null };
}
