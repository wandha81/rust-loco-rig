export { requireActiveAgent, requireProjectParticipant, validateAssignee, projectIdForTask, assertDatabaseEnabled } from "./infrastructure/database-access";
export type { AuthorizedAgent } from "./infrastructure/database-access";
export { delegationPrecheckAgent, requireDispatchAuthority } from "./infrastructure/delegation-authority";
export { assertRimoraApiEnabled, actingRoleForRank, isRimoraCSuiteRank, isRimoraManagementRank, isRimoraHigherManagementRank, requireRimoraRanks, requireProjectParticipantOrManagement, requireActiveAgent as requireRimoraActiveAgent, requireActiveProject as requireRimoraActiveProject, type AuthorizedAgent as RimoraAuthorizedAgent } from "./infrastructure/rimora-access";
export {
  requireActiveBot as requireGitHubActiveBot,
  requireProjectManagerBot as requireGitHubProjectManagerBot,
  recordLinkedActivity as recordGitHubLinkedActivity,
} from "./infrastructure/github-access";
export {
  requireActiveBot as requireJiraActiveBot,
  requireProjectManagerBot as requireJiraProjectManagerBot,
  recordLinkedActivity as recordJiraLinkedActivity,
} from "./infrastructure/jira-access";
export {
  requireActiveBot as requireGoogleDriveActiveBot,
  requireProjectManagerBot as requireGoogleDriveProjectManagerBot,
  recordLinkedActivity as recordGoogleDriveLinkedActivity,
} from "./infrastructure/google-drive-access";
export {
  TOOL_APPROVAL_MAX_TTL_MS,
  approvalChallengeBinding,
  commitApprovalTransition,
  resolveActiveToolApprover,
  resolveConfiguredToolApprover,
  validateToolApprovalInput,
} from "./infrastructure/tool-approval-store";
export type {
  AuthenticatedToolApprover,
  ApprovalTransitionInput,
  ResolvedToolApprover,
  ToolApprovalDecisionInput,
} from "./infrastructure/tool-approval-store";
export { ToolExecutionError, safeExecutionFailure } from "./domain/errors";
export {
  createPinnedLookup, tlsServername, withEgressGuard,
  type HttpEgressDependencies, type HttpEgressRequest, type HttpResponseMetadata,
} from "./infrastructure/transport/http-egress";
export {
  assertDestinationNameAllowed, assertResolvedAddressesAllowed, classifyAddress,
  isPrivateHttpOverrideAllowed, parseHttpUrl,
  type AddressClass, type ParsedHttpDestination, type ResolvedAddress,
} from "./infrastructure/transport/net-guard";
export { DEFAULT_TOOLSPACE_DIR, TOOLSPACE_ROOT_ENV, resolveToolspaceRoot } from "./infrastructure/workspace-root";
export { describeToolOutcomes, isTerminalOutcome, riskPhrase, type ToolLoopOutcome, type ToolLoopOutcomeStatus } from "./domain/loop-contract";
