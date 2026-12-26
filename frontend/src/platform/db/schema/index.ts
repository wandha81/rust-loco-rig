/** Canonical Drizzle schema barrel; table modules remain in FK dependency order. */

// Master data first: `agents` references `departments` via `agents.departmentId`.
export { departments, organizations } from "./master-data";

export { aiModels, agents, modelPricing } from "./agents";

export { skills, skillResources, agentSkills, contextDocuments } from "./knowledge";

export { appState, visitors, assistantSettings, dressCodeDays } from "./office";

export { authUsers, authSessions, rateLimitBuckets, enterpriseResets } from "./identity";

export {
  employeeAccounts,
  employeeSessions,
  employeeWorkstationPreferences,
  agentSwarmMappings,
  employeeFallbackTasks,
  orchestrationEvents,
  employeeAccountEvents,
  employeePresence,
} from "./employee";

export { workflowDefinitions, mermaidDiagrams } from "./workflows";

export { meetings, meetingRuns } from "./meetings";

export {
  projects,
  projectMembers,
  tasks,
  scrumNotes,
  projectSprints,
  projectSprintSnapshots,
  projectPhases,
  projectReports,
  projectStatusRequests,
  projectActivity,
} from "./projects";

export { chatMessages, chatSessions, chatMemories, chatFeedback } from "./chat";

export { projectDelegationRuns } from "./delegation";

export { projectBudgets, financeEntries, revenueEntries, agentCostPostings } from "./finance";

export { notifications, notificationDeliveries, notificationLog } from "./notifications";

export { aiCalls, auditRuns, auditArchiveMarks } from "./audit";

export { aiCallSpans } from "./ai-call-spans";

export { otelSpans, approvalLedger } from "./observability";

export { verificationLinks, verificationSnapshots, verificationSnapshotRuns } from "./verification";

export { approvalRequests, remoteExecutionJobs, remoteProviderEvents, remoteExecutionEvents } from "./remote-execution";

export {
  toolExecutionRequests,
  toolTelegramUpdates,
  toolApprovals,
  approvalChannelEvents,
  toolExecutionEvents,
} from "./tooling";

export {
  deepagentRunBindings,
  deepagentCheckpoints,
  deepagentCheckpointWrites,
  deepagentContinuations,
  deepagentOffloads,
  agentScratchFiles,
  agentLongTermMemories,
} from "./deepagent";

export {
  sdlcArtifacts,
  agentAsyncTasks,
  agentAsyncTaskEvents,
  phaseGateDecisions,
  phaseRiskAcceptances,
  crWorkflowEvents,
} from "./delivery";
