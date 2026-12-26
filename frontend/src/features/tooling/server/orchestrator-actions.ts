import "server-only";

/**
 * Cross-feature seam for approval decisions (approvals ingress consumes
 * these here); the orchestration engine stays in `infrastructure/orchestrator`.
 */
export { submitApprovalDecision, submitToolRequest, type SubmitToolRequestInput, type ToolServiceResult } from "../infrastructure/orchestrator";
