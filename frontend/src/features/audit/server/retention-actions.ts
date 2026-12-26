import "server-only";

/**
 * Cross-feature seam for retention reads (approvals/meetings maintenance and
 * workspace clean-start consume them here); storage stays in
 * `infrastructure/retention-store`.
 */
export { RETENTION_RUN_CAP, RETENTION_TRAILS, getRetentionDays, retentionCutoff } from "../infrastructure/retention-store";
