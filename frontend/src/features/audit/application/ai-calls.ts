import type { ActionResult } from "@/shared/result";

export interface ObservabilitySettings {
  captureBodies: boolean;
  maxBodyChars: number;
  retentionDays: number;
}

export interface ObservabilityRefusals {
  /** The owner-CEO rule for a real session. */
  ownerRequired: string;
  /** Retention changes are not available in unauthenticated demo mode. */
  demoRetention: string;
  archiveKeepsEverything: string;
}

export interface AiCallSettingsDeps {
  currentSettings(): Promise<ObservabilitySettings>;
  saveSettings(input: ObservabilitySettings): Promise<string | null>;
  /** True only for the owner-CEO of the live workspace. */
  ownerCeoExists(): Promise<boolean>;
  cutoff(windowDays: number): Date | null;
  archiveBefore(cutoff: Date): Promise<number>;
  validate(input: ObservabilitySettings): string | null;
  refusals: ObservabilityRefusals;
}

export const OBSERVABILITY_OWNER_REFUSAL =
  "Only the owner-CEO can change AI call observability settings; a CEO-ranked non-owner does not qualify.";
export const ARCHIVE_OWNER_REFUSAL =
  "Only the owner-CEO can archive AI call records; a CEO-ranked non-owner does not qualify.";

/**
 * Saves the observability policy. A real session must resolve the owner-CEO; demo mode may
 * change neither capture nor the retention window, and an unchanged demo policy still saves.
 */
export async function saveObservabilitySettings(
  input: { captureBodies: boolean; maxBodyChars: number; retentionDays: number },
  demo: boolean,
  deps: AiCallSettingsDeps,
): Promise<ActionResult<ObservabilitySettings>> {
  if (demo) {
    const current = await deps.currentSettings();
    if (input.retentionDays !== current.retentionDays) return { ok: false, error: deps.refusals.demoRetention };
  } else if (!(await deps.ownerCeoExists())) {
    return { ok: false, error: deps.refusals.ownerRequired };
  }

  const saved = await deps.saveSettings({
    captureBodies: input.captureBodies,
    maxBodyChars: input.maxBodyChars,
    retentionDays: input.retentionDays,
  });
  if (saved) return { ok: false, error: saved };
  return { ok: true, data: { captureBodies: input.captureBodies, maxBodyChars: input.maxBodyChars, retentionDays: input.retentionDays } };
}

/**
 * Hides calls older than the stored window. Archive, never delete: the rows keep their
 * `archived_at` stamp. A caller may narrow the window, never beyond the stored policy's bounds,
 * and `0` is refused with a readable reason rather than silently doing nothing.
 */
export async function archiveObservabilityCalls(
  input: { retentionDays?: unknown } | undefined,
  deps: AiCallSettingsDeps,
): Promise<ActionResult<{ hidden: number; windowDays: number }>> {
  if (!(await deps.ownerCeoExists())) return { ok: false, error: deps.refusals.ownerRequired };

  const settings = await deps.currentSettings();
  const requested = input?.retentionDays === undefined ? settings.retentionDays : Number(input.retentionDays);
  const windowDays = Number.isInteger(requested) ? requested : settings.retentionDays;
  const problem = deps.validate({ ...settings, retentionDays: windowDays });
  if (problem) return { ok: false, error: problem };

  const cutoff = deps.cutoff(windowDays);
  if (!cutoff) return { ok: false, error: deps.refusals.archiveKeepsEverything };

  const hidden = await deps.archiveBefore(cutoff);
  return { ok: true, data: { hidden, windowDays } };
}
