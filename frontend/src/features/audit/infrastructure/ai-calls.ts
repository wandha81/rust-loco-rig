import "server-only";
import { aiCallArchiveCutoff, archiveAiCallsBefore, getAiCallSettings, saveAiCallSettings, validateAiCallSettings } from "@/features/telemetry";
import type { AiCallObservabilitySettingsDTO } from "@/features/telemetry/ui/ai-call-vocab";

/** The existing observability helpers, bound where they already live. */
export const aiCallSettingsRepository = {
  currentSettings: getAiCallSettings,
  saveSettings: (input: AiCallObservabilitySettingsDTO) => saveAiCallSettings(input),
  validate: (input: AiCallObservabilitySettingsDTO) => validateAiCallSettings(input),
  cutoff: aiCallArchiveCutoff,
  archiveBefore: archiveAiCallsBefore,
};
