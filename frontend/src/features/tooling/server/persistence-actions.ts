import "server-only";

/**
 * Cross-feature seam for tool-request persistence reads/writes (approvals
 * ingress and delivery consume them here); storage stays in
 * `infrastructure/persistence/tool-requests`.
 */
export { expireToolRequest, getToolRequest } from "../infrastructure/persistence/tool-requests";
