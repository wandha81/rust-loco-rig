import type { SdlcPhaseKey } from "@/shared/sdlc";

/** One delegated step of a project-creation delegation run, as shown on the project page. */
export interface ProjectDelegationStepBriefDTO {
  key: string;
  label: string;
  detail: string;
  phase: SdlcPhaseKey | null;
  agentName: string;
  skills: string[];
}

/** Statuses of the durable project-creation delegation run. */
export type ProjectDelegationRunStatus =
  | "queued"
  | "running"
  | "awaiting_approval"
  | "approved"
  | "rejected"
  | "failed"
  | "expired";

/** The project-creation delegation run summary shown on the project detail page. */
export interface ProjectDelegationBriefDTO {
  runId: string;
  status: ProjectDelegationRunStatus;
  /** Name of the workflow the run was queued with. */
  workflowName: string;
  steps: ProjectDelegationStepBriefDTO[];
  createdAt: string;
  approvalExpiresAt: string | null;
  /** LangGraph thread id — the checkpoint history is keyed by it. */
  threadId: string;
  ctoName: string;
  leadName: string;
  /** The CTO/lead A2A discussion, in recorded order. */
  transcript: Array<{ agentId: number | null; name: string; role: string; text: string }>;
  summary: string;
  body: string;
  documentSource: "model" | "local";
  sourceLabel: string;
  decisionNote: string;
  errorDetail: string | null;
  updatedAt: string;
  completedAt: string | null;
}

/** Runtime state of a workflow node in the execution cockpit graph. */
export type DelegationNodeRuntime = "done" | "active" | "paused" | "pending" | "skipped";

/** One LangGraph checkpoint (MemorySaver time-travel history) recorded for the run's thread. */
export interface DelegationCheckpointDTO {
  checkpointId: string;
  parentCheckpointId: string | null;
  type: string;
  /** Graph step number from the checkpoint metadata, when present. */
  step: number | null;
  /** `input` | `loop` | `update`, from the checkpoint metadata. */
  source: string | null;
  createdAt: string;
}

/** One controlled-tool-harness call made by a bot during the run. */
export interface DelegationToolCallDTO {
  requestId: string;
  toolName: string;
  status: string;
  principalName: string;
  createdAt: string;
  completedAt: string | null;
  errorCategory: string | null;
}

/** One versioned virtual-filesystem artifact of the project. */
export interface DelegationArtifactDTO {
  id: number;
  path: string;
  phase: string;
  version: number;
  status: "draft" | "published";
  sha256: string;
  byteLength: number;
  authorName: string;
  createdAt: string;
  publishedReportId: number | null;
  /** External pushes observed in tool-harness calls that referenced this path. */
  pushedTo: Array<"github" | "jira">;
  /** True when the artifact's `sourceThreadId` is the run's thread. */
  fromThisRun: boolean;
  content: string;
  contentTruncated: boolean;
}

/** One provider call (LangSmith-style leaf span) correlated with the run. */
export interface DelegationTraceSpanDTO {
  callId: string;
  workflow: string;
  provider: string;
  modelId: string;
  actorName: string;
  status: string;
  latencyMs: number;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  createdAt: string;
}
