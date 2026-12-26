import "server-only";

/**
 * Cross-feature seam for request-option reads (other features' read models
 * consume them here); persistence stays in `infrastructure/request-options`.
 */
export { getRequestOptions } from "../infrastructure/request-options";
