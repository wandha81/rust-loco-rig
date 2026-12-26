import "server-only";

/**
 * Server-side workflow definition reads for other features' server code and the
 * staff pages. Deliberately not a "use server" module: these are internal reads
 * behind the staff boundary, not client-callable actions. The barrel stays
 * client-safe (domain vocabulary only), so this seam carries the persistence reads.
 */
export { ensureWorkflowSeed, getWorkflow, getWorkflowBySlug, listWorkflows } from "../infrastructure/definitions";
