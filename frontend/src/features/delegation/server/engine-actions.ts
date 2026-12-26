import "server-only";

/**
 * Cross-feature seam for the delegation engine queue (projects creation
 * queues through here); the LangGraph engine stays in `infrastructure/`.
 */
export { queueProjectDelegation } from "../infrastructure/project-delegation";
