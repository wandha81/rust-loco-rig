import "server-only";

/**
 * Cross-feature seam for verification ingestion (projects verification-pull
 * reads/writes through here); adapters stay in `infrastructure/`.
 */
export { ingestVerificationEvidence, PullFailure } from "../infrastructure/ingest";
export type { PullActor, PullResult, VerificationLink } from "../infrastructure/ingest";
export { rasqSource } from "../infrastructure/rasq-client";
