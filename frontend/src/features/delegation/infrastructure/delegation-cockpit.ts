import "server-only";
import { and, asc, desc, eq, gte, inArray, lte, or, sql } from "drizzle-orm";
import { db } from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { configuredDelegationWorkflow, type ProjectDelegationDTO } from "./project-delegation";
import { readArtifactContent } from "@/features/delivery/server/harness-actions";
import { emptyWorkflowGraph } from "@/features/workflows";
import { loadOtelSpansForRun, summarizeOtelCost } from "@/features/telemetry";
import type {
  DelegationArtifactDTO,
  DelegationCheckpointDTO,
  DelegationToolCallDTO,
  DelegationTraceSpanDTO,
  ProjectDelegationBriefDTO,
} from "../domain/delegation-dto";
import type { DelegationCockpitDTO } from "../application/cockpit-dto";

/**
 * Data assembly for the LangGraph execution cockpit on the project detail page.
 *
 * Everything here is recorded truth: LangGraph checkpoints written by the
 * `LibSQLCheckpointSaver` for the run's thread, controlled-tool-harness calls made by the
 * run's bots, the versioned SDLC virtual filesystem, and `ai_calls` telemetry correlated to
 * the run. A render never calls a provider and never mutates a row.
 */

const MAX_CHECKPOINTS = 200;
const MAX_TOOLS = 100;
const MAX_ARTIFACTS = 50;
const MAX_ARTIFACT_CHARS = 16_000;
const MAX_TRACES = 200;
/** Tool/model calls may straddle the run's timestamps by seconds of clock skew. */
const WINDOW_SLACK_MS = 5 * 60_000;

type RunRow = typeof s.projectDelegationRuns.$inferSelect;

/** Tool-harness call with the raw arguments kept for artifact push-marking, then stripped. */
interface ToolCallWithArgs extends DelegationToolCallDTO {
  argumentsJson?: Record<string, unknown>;
}

function iso(value: Date | number | null | undefined): string {
  if (value === null || value === undefined) return new Date(0).toISOString();
  return (typeof value === "number" ? new Date(value) : value).toISOString();
}

function toBrief(run: ProjectDelegationDTO, threadId: string): ProjectDelegationBriefDTO {
  return {
    runId: run.runId,
    status: run.status,
    workflowName: run.workflowName,
    steps: run.steps.map((step) => ({
      key: step.key,
      label: step.label,
      detail: step.detail,
      phase: step.phase,
      agentName: step.agentName,
      skills: step.skills,
    })),
    createdAt: run.createdAt,
    approvalExpiresAt: run.approvalExpiresAt,
    threadId,
    ctoName: run.ctoName,
    leadName: run.leadName,
    transcript: run.transcript.map((line) => ({
      agentId: line.agentId,
      name: line.name,
      role: line.role,
      text: line.text,
    })),
    summary: run.summary,
    body: run.body,
    documentSource: run.source,
    sourceLabel: run.sourceLabel,
    decisionNote: run.decisionNote,
    errorDetail: run.errorDetail,
    updatedAt: run.updatedAt,
    completedAt: run.completedAt,
  };
}

function parseCheckpointMeta(metadataJson: string): { step: number | null; source: string | null } {
  try {
    const parsed: unknown = JSON.parse(metadataJson);
    if (!parsed || typeof parsed !== "object") return { step: null, source: null };
    const meta = parsed as Record<string, unknown>;
    const step = typeof meta.step === "number" && Number.isFinite(meta.step) ? meta.step : null;
    const source = typeof meta.source === "string" ? meta.source : null;
    return { step, source };
  } catch {
    // A corrupt metadata blob still shows the checkpoint, without step/source labels.
    return { step: null, source: null };
  }
}

export async function getDelegationCockpit(projectId: number): Promise<DelegationCockpitDTO> {
  const configured = await configuredDelegationWorkflow(projectId);
  const workflow = configured.workflow
    ? {
        id: configured.workflow.id,
        name: configured.workflow.name,
        slug: configured.workflow.slug,
        category: configured.workflow.category,
        description: configured.workflow.description,
        isTemplate: configured.workflow.isTemplate,
        source: configured.source,
      }
    : null;
  const graph = configured.workflow?.graph ?? emptyWorkflowGraph();

  // The thread id is the checkpoint key; read it from the run row the DTO was built from.
  let runRow: RunRow | undefined;
  if (configured.run) {
    [runRow] = await db
      .select()
      .from(s.projectDelegationRuns)
      .where(eq(s.projectDelegationRuns.runId, configured.run.runId))
      .limit(1);
  }
  const threadId = runRow?.threadId ?? "";
  const brief = configured.run ? toBrief(configured.run, threadId) : null;
  // Lifecycle gate fields ride along at runtime only: the shared brief type in
  // the delegation-domain brief type is intentionally narrow, so CockpitLifecycleGate reads these through
  // a local cast instead of widening the DTO.
  const run = brief && runRow
    ? { ...brief, lifecycleStatus: runRow.lifecycleStatus, lifecyclePhase: runRow.lifecyclePhase, lifecycleGateVersion: runRow.lifecycleGateVersion }
    : brief;

  const checkpoints = await loadCheckpoints(threadId);
  const tools = await loadTools(projectId, runRow);
  const artifacts = await loadArtifacts(projectId, threadId, tools);
  const traces = await loadTraces(runRow);
  const otelSpans = runRow ? await loadOtelSpansForRun(runRow.runId, MAX_TRACES) : [];
  const state = buildState(projectId, configured, brief, checkpoints.length, tools.length, traces.length);

  const otelCostByPhase = summarizeOtelCost(otelSpans);
  return { run, workflow, graph, checkpoints, tools, artifacts, traces, otelSpans, otelCostByPhase, state };
}

async function loadCheckpoints(threadId: string): Promise<DelegationCheckpointDTO[]> {
  if (!threadId) return [];
  const rows = await db
    .select()
    .from(s.deepagentCheckpoints)
    .where(eq(s.deepagentCheckpoints.threadId, threadId))
    .orderBy(asc(s.deepagentCheckpoints.createdAt), s.deepagentCheckpoints.checkpointId)
    .limit(MAX_CHECKPOINTS);
  return rows.map((row) => {
    const { step, source } = parseCheckpointMeta(row.metadataJson);
    return {
      checkpointId: row.checkpointId,
      parentCheckpointId: row.parentCheckpointId,
      type: row.type,
      step,
      source,
      createdAt: iso(row.createdAt),
    };
  });
}

async function loadTools(projectId: number, runRow: RunRow | undefined): Promise<ToolCallWithArgs[]> {
  const principalIds = new Set<number>();
  let windowStart: Date | null = null;
  let windowEnd: Date | null = null;
  if (runRow) {
    for (const id of [runRow.ctoAgentId, runRow.leadAgentId]) {
      if (id !== null) principalIds.add(id);
    }
    windowStart = new Date(runRow.createdAt.getTime() - WINDOW_SLACK_MS);
    windowEnd = new Date((runRow.completedAt ?? new Date()).getTime() + WINDOW_SLACK_MS);
    try {
      const steps: Array<{ agentId?: number | null }> = JSON.parse(runRow.stepsJson);
      for (const step of steps) if (typeof step.agentId === "number") principalIds.add(step.agentId);
    } catch {
      // Steps are already surfaced through the run DTO; a corrupt blob adds no principals.
    }
  } else {
    // No run: the project's own staff still get their tool calls listed.
    const [project] = await db
      .select({ leadId: s.projects.leadId })
      .from(s.projects)
      .where(eq(s.projects.id, projectId))
      .limit(1);
    if (project?.leadId !== null && project?.leadId !== undefined) principalIds.add(project.leadId);
    const members = await db
      .select({ agentId: s.projectMembers.agentId })
      .from(s.projectMembers)
      .where(eq(s.projectMembers.projectId, projectId));
    for (const member of members) principalIds.add(member.agentId);
  }
  if (!principalIds.size) return [];

  const filters = [inArray(s.toolExecutionRequests.principalAgentId, [...principalIds])];
  if (windowStart && windowEnd) {
    filters.push(gte(s.toolExecutionRequests.createdAt, windowStart));
    filters.push(lte(s.toolExecutionRequests.createdAt, windowEnd));
  }
  const rows = await db
    .select({
      requestId: s.toolExecutionRequests.requestId,
      toolName: s.toolExecutionRequests.toolName,
      status: s.toolExecutionRequests.status,
      principalName: s.toolExecutionRequests.principalNameSnapshot,
      createdAt: s.toolExecutionRequests.createdAt,
      completedAt: s.toolExecutionRequests.completedAt,
      errorCategory: s.toolExecutionRequests.errorCategory,
      argumentsJson: s.toolExecutionRequests.argumentsJson,
    })
    .from(s.toolExecutionRequests)
    .where(and(...filters))
    .orderBy(desc(s.toolExecutionRequests.createdAt))
    .limit(MAX_TOOLS);

  return rows.map((row) => ({
    requestId: row.requestId,
    toolName: row.toolName,
    status: String(row.status),
    principalName: row.principalName,
    createdAt: iso(row.createdAt),
    completedAt: row.completedAt ? iso(row.completedAt) : null,
    errorCategory: row.errorCategory ? String(row.errorCategory) : null,
    argumentsJson: (row.argumentsJson ?? undefined) as Record<string, unknown> | undefined,
  }));
}

async function loadArtifacts(
  projectId: number,
  threadId: string,
  tools: ToolCallWithArgs[],
): Promise<DelegationArtifactDTO[]> {
  const rows = await db
    .select()
    .from(s.sdlcArtifacts)
    .where(eq(s.sdlcArtifacts.projectId, projectId))
    .orderBy(desc(s.sdlcArtifacts.createdAt))
    .limit(MAX_ARTIFACTS * 4);
  if (!rows.length) return [];

  const authorIds = [...new Set(rows.map((row) => row.authorAgentId))];
  const authors = authorIds.length
    ? await db.select({ id: s.agents.id, name: s.agents.name }).from(s.agents).where(inArray(s.agents.id, authorIds))
    : [];
  const nameById = new Map(authors.map((author) => [author.id, author.name]));

  // Latest version per path; the query above is newest-first.
  const latestByPath = new Map<string, (typeof rows)[number]>();
  for (const row of rows) if (!latestByPath.has(row.path)) latestByPath.set(row.path, row);

  const out: DelegationArtifactDTO[] = [];
  for (const row of [...latestByPath.values()].slice(0, MAX_ARTIFACTS)) {
    const content = await readArtifactContent(row);
    const pushedTo: Array<"github" | "jira"> = [];
    for (const tool of tools) {
      const family = tool.toolName.startsWith("github.") ? "github" : tool.toolName.startsWith("jira.") ? "jira" : null;
      if (!family || pushedTo.includes(family)) continue;
      if (argumentsMentionsPath(tool.argumentsJson, row.path)) pushedTo.push(family);
    }
    out.push({
      id: row.id,
      path: row.path,
      phase: row.phase,
      version: row.version,
      status: row.status === "published" ? "published" : "draft",
      sha256: row.contentSha256,
      byteLength: row.byteLength,
      authorName: nameById.get(row.authorAgentId) ?? "unknown",
      createdAt: iso(row.createdAt),
      publishedReportId: row.publishedReportId,
      pushedTo,
      fromThisRun: threadId !== "" && row.sourceThreadId === threadId,
      content: content.slice(0, MAX_ARTIFACT_CHARS),
      contentTruncated: content.length > MAX_ARTIFACT_CHARS,
    });
  }
  return out;
}

async function loadTraces(runRow: RunRow | undefined): Promise<DelegationTraceSpanDTO[]> {
  if (!runRow) return [];
  const runAgents = new Set<number>();
  for (const id of [runRow.ctoAgentId, runRow.leadAgentId]) if (id !== null) runAgents.add(id);

  const windowStart = new Date(runRow.createdAt.getTime() - WINDOW_SLACK_MS);
  const windowEnd = new Date((runRow.completedAt ?? new Date()).getTime() + WINDOW_SLACK_MS);
  // Older rows predate the delegation correlation column: fall back to the run's window and
  // the CTO/lead actors (the ids the delegation worker calls providers with).
  const fallback = and(
    eq(s.aiCalls.workflow, "sdlc_report"),
    runAgents.size ? inArray(s.aiCalls.actorId, [...runAgents]) : sql`1 = 0`,
    gte(s.aiCalls.createdAt, windowStart),
    lte(s.aiCalls.createdAt, windowEnd),
  );
  const rows = await db
    .select({
      id: s.aiCalls.id,
      callId: s.aiCalls.callId,
      workflow: s.aiCalls.workflow,
      provider: s.aiCalls.provider,
      modelId: s.aiCalls.modelId,
      actorName: s.aiCalls.actorName,
      status: s.aiCalls.status,
      latencyMs: s.aiCalls.latencyMs,
      inputTokens: s.aiCalls.inputTokens,
      outputTokens: s.aiCalls.outputTokens,
      totalTokens: s.aiCalls.totalTokens,
      createdAt: s.aiCalls.createdAt,
    })
    .from(s.aiCalls)
    .where(or(eq(s.aiCalls.delegationRunId, runRow.runId), fallback))
    .orderBy(s.aiCalls.createdAt)
    .limit(MAX_TRACES);

  const seen = new Set<number>();
  const out: DelegationTraceSpanDTO[] = [];
  for (const row of rows) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    out.push({
      callId: row.callId,
      workflow: row.workflow,
      provider: row.provider,
      modelId: row.modelId,
      actorName: row.actorName,
      status: row.status,
      latencyMs: row.latencyMs,
      inputTokens: row.inputTokens,
      outputTokens: row.outputTokens,
      totalTokens: row.totalTokens,
      createdAt: iso(row.createdAt),
    });
  }
  return out;
}



function buildState(
  projectId: number,
  configured: Awaited<ReturnType<typeof configuredDelegationWorkflow>>,
  brief: ProjectDelegationBriefDTO | null,
  checkpointCount: number,
  toolCount: number,
  traceCount: number,
): Record<string, unknown> {
  return {
    threadId: brief?.threadId ?? "",
    runId: brief?.runId ?? null,
    projectId,
    project: configured.project,
    status: brief?.status ?? "no_run",
    workflow: configured.workflow
      ? { id: configured.workflow.id, slug: configured.workflow.slug, name: configured.workflow.name, source: configured.source }
      : null,
    ctoName: brief?.ctoName ?? null,
    leadName: brief?.leadName ?? null,
    steps: brief?.steps ?? [],
    transcriptLines: brief?.transcript.length ?? 0,
    document: brief ? { source: brief.documentSource, sourceLabel: brief.sourceLabel, summary: brief.summary } : null,
    approvalExpiresAt: brief?.approvalExpiresAt ?? null,
    decisionNote: brief?.decisionNote ?? "",
    errorDetail: brief?.errorDetail ?? null,
    counts: { checkpoints: checkpointCount, toolCalls: toolCount, providerCalls: traceCount },
    createdAt: brief?.createdAt ?? null,
    updatedAt: brief?.updatedAt ?? null,
    completedAt: brief?.completedAt ?? null,
  };
}

/** `argumentsJson` mentions an artifact when any string value contains its path or basename. */
function argumentsMentionsPath(args: Record<string, unknown> | undefined, path: string): boolean {
  if (!args) return false;
  const base = path.split("/").pop() ?? path;
  const stack: unknown[] = [args];
  while (stack.length) {
    const value = stack.pop();
    if (typeof value === "string") {
      if (value.includes(path) || (base.length > 3 && value.includes(base))) return true;
    } else if (Array.isArray(value)) {
      stack.push(...value);
    } else if (value && typeof value === "object") {
      stack.push(...Object.values(value as Record<string, unknown>));
    }
  }
  return false;
}
