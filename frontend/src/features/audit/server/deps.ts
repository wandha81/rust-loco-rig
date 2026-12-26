import "server-only";
import { DEMO_MODE_RETENTION_REFUSAL } from "@/platform/auth/session-rules";
import { workspaceCeo } from "@/features/identity";
import { ARCHIVE_OWNER_REFUSAL, OBSERVABILITY_OWNER_REFUSAL } from "../application/ai-calls";
import { KEEP_EVERYTHING_REFUSAL } from "../application/retention";
import { aiCallSettingsRepository } from "../infrastructure/ai-calls";
import { retentionRepository } from "../infrastructure/retention";

/** The single binding for the audit retention and archive use cases. */
export const retentionDeps = {
  workspace: retentionRepository.workspace,
  operator: retentionRepository.operator,
  operatorError: retentionRepository.operatorError,
  currentWindow: retentionRepository.currentWindow,
  saveWindow: retentionRepository.saveWindow,
  cutoff: retentionRepository.cutoff,
  recordWindow: retentionRepository.recordWindow,
  candidates: retentionRepository.candidates,
  isMarkFree: retentionRepository.isMarkFree,
  archiveTelemetry: retentionRepository.archiveTelemetry,
  recordArchive: retentionRepository.recordArchive,
};

const ownerCeoExists = async (): Promise<boolean> => (await workspaceCeo()) !== null;

/** The AI-call policy and archive share the owner-CEO read and the stored policy. */
export const aiCallSettingsDeps = {
  currentSettings: aiCallSettingsRepository.currentSettings,
  saveSettings: aiCallSettingsRepository.saveSettings,
  validate: aiCallSettingsRepository.validate,
  cutoff: aiCallSettingsRepository.cutoff,
  archiveBefore: aiCallSettingsRepository.archiveBefore,
  ownerCeoExists,
  refusals: {
    ownerRequired: OBSERVABILITY_OWNER_REFUSAL,
    demoRetention: DEMO_MODE_RETENTION_REFUSAL,
    archiveKeepsEverything: KEEP_EVERYTHING_REFUSAL,
  },
};

/** The archive run reads the same policy but publishes its own owner-only wording. */
export const aiCallArchiveDeps = {
  ...aiCallSettingsDeps,
  refusals: { ...aiCallSettingsDeps.refusals, ownerRequired: ARCHIVE_OWNER_REFUSAL },
};
