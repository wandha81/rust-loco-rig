/**
 * DeepAgent specialist assembly (extracted from `deepagent-reports.ts`):
 * read-tool scoping, specialist specs, durable child tasks, candidate context.
 */
import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { tool } from "langchain";
import { z } from "zod";
import { db } from "@/platform/db/client";
import { agentAsyncTaskEvents, agentAsyncTasks, agentSkills, agents, aiModels, deepagentRunBindings, projectMembers, projects, skills } from "@/platform/db/schema/index";
import { isSdlcPhaseKey, phaseMeta, type PhaseFacts, type SdlcPhaseKey } from "@/shared/sdlc";
import { buildDelegationContext } from "./context";
import { resolveDelegationPrincipal, type DelegationChildDTO } from "./identity";
import {
  authorizeDeepAgentRunBinding,
  createDeepAgentRunBinding,
  createDeepAgentChildRunBinding,
  resolveActiveProjectCto,
  type DeepAgentRunBinding,
  type DeepAgentRunPrincipal,
} from "./deepagent/run-bindings";
import {runDeepAgentReportReview, type DeepAgentChildTaskLifecycle, type DeepAgentSpecialistConfig} from "@/features/delivery/server/report-actions";
import { getTool } from "@/ai/tools/registry";
import { submitToolRequest } from "@/features/tooling/server/orchestrator-actions";
import { specialistContextBrief } from "./deepagent-report-briefs";
import type { ProjectMemberCandidate, ResolvedProviderModel } from "./deepagent-report-candidates";
import { MAX_SPECIALIST_NAME_CHARS, MAX_SPECIALIST_TITLE_CHARS, MAX_SPECIALIST_DEPARTMENT_CHARS, MAX_SPECIALIST_PERSONA_CHARS } from "./deepagent-report-candidates";





export const CHILD_READ_TOOL_NAMES = ["db.projects.get", "db.tasks.list"] as const;

export const CHILD_READ_TOOL_CALL_MAX = 4;

export const CHILD_READ_TOOL_RESULT_MAX_BYTES = 16_384;

export function childReadTools(input: {
  projectId: number;
  agentId: number;
  runId: string;
  taskId: string;
  authorizeCall: () => Promise<boolean>;
}) {
  let calls = 0;
  const invoke = async (toolName: typeof CHILD_READ_TOOL_NAMES[number], args: Record<string, unknown>): Promise<string> => {
    if (calls >= CHILD_READ_TOOL_CALL_MAX) throw new Error("Child read-tool budget exhausted.");
    calls++;
    if (!(await input.authorizeCall())) throw new Error("Child project membership or context is no longer authorized.");
    if ((toolName === "db.projects.get" && args.id !== input.projectId)
      || (toolName === "db.tasks.list" && args.projectId !== input.projectId)) {
      throw new Error("The child read is outside its assigned project.");
    }
    const registered = getTool(toolName, 1);
    if (!registered || registered.risk !== "read" || registered.approval !== "never") {
      throw new Error("The child read tool is not eligible for the read-only delegation path.");
    }
    const digest = createHash("sha256").update(JSON.stringify(args)).digest("hex");
    const idempotencyKey = `deepagent:${input.runId}:${input.taskId}:${toolName}:${digest}`;
    const result = await submitToolRequest({
      toolName,
      toolVersion: 1,
      arguments: args,
      principal: { agentId: input.agentId, source: "ai" },
      source: "ai",
      idempotencyKey,
    });
    if (!result.ok || result.data.status !== "succeeded" || result.data.requiresApproval) {
      throw new Error("The RIMORA read-only tool request was refused.");
    }
    const serialized = JSON.stringify(result.data.result ?? null);
    if (Buffer.byteLength(serialized, "utf8") > CHILD_READ_TOOL_RESULT_MAX_BYTES) {
      throw new Error("The child read result exceeds its output budget.");
    }
    return serialized;
  };
  return [
    tool((args: { id: number }) => invoke("db.projects.get", args), {
      name: "db.projects.get",
      description: "Read this review's assigned project through RIMORA's authorized tool harness.",
      schema: z.object({ id: z.number().int().positive() }).strict(),
    }),
    tool((args: { projectId: number; limit?: number; offset?: number; status?: string }) => invoke("db.tasks.list", args), {
      name: "db.tasks.list",
      description: "Read a bounded page of tasks from this review's assigned project through RIMORA.",
      schema: z.object({
        projectId: z.number().int().positive(),
        status: z.enum(["backlog", "todo", "in_progress", "blocked", "done"]).optional(),
        limit: z.number().int().min(1).max(25).optional(),
        offset: z.number().int().min(0).max(1_000_000).optional(),
      }).strict(),
    }),
  ];
}

export function specialistSpec(input: {
  candidate: ProjectMemberCandidate;
  model: ResolvedProviderModel;
  name: string;
  phase: SdlcPhaseKey;
  contextBlock: string;
  authorizeCall: () => Promise<boolean>;
  binding?: DeepAgentRunBinding;
  principal?: DeepAgentRunPrincipal;
  asyncTaskId?: string;
  tools: ReturnType<typeof childReadTools>;
}): DeepAgentSpecialistConfig {
  const skillLine = input.candidate.skills.map((skill) => skill.name).slice(0, 8).join(", ");
  return {
    name: input.name,
    description: `${input.candidate.title} (${input.candidate.department}) — ${skillLine || input.candidate.rank} specialist for the phase review.`.slice(0, 200),
    systemPrompt: input.contextBlock.slice(0, 70_000),
    persona: input.candidate.persona,
    agentId: input.candidate.id,
    agentName: input.candidate.name,
    model: input.model.target,
    authorizeCall: input.authorizeCall,
    ...(input.binding ? { binding: input.binding } : {}),
    ...(input.principal ? { principal: input.principal } : {}),
    ...(input.asyncTaskId ? { asyncTaskId: input.asyncTaskId } : {}),
    tools: input.tools,
    allowedToolNames: CHILD_READ_TOOL_NAMES,
  };
}

export async function ensureDurableChildTasks(input: {
  parentTaskId: string;
  parentBinding: DeepAgentRunBinding;
  principal: DeepAgentRunPrincipal;
  projectId: number;
  ctoAgentId: number;
  children: readonly { candidate: ProjectMemberCandidate; contextBlock: string }[];
}): Promise<Map<number, { binding: DeepAgentRunBinding; taskId: string }> | null> {
  const prepared: Array<{ candidate: ProjectMemberCandidate; binding: DeepAgentRunBinding; taskId: string; bodyHash: string; payloadJson: string }> = [];
  for (const child of input.children) {
    const taskId = `dgr_${input.parentTaskId}_${child.candidate.id}`.slice(0, 150);
    const bodyHash = createHash("sha256").update(child.contextBlock).digest("hex");
    const [existingBinding] = await db.select().from(deepagentRunBindings).where(and(
      eq(deepagentRunBindings.parentRunId, input.parentBinding.runId),
      eq(deepagentRunBindings.agentId, child.candidate.id),
    )).limit(1);
    const binding = existingBinding ?? await createDeepAgentChildRunBinding({
      parentRunId: input.parentBinding.runId,
      principal: input.principal,
      agentId: child.candidate.id,
      asyncTaskId: taskId,
    });
    if (!binding || binding.parentRunId !== input.parentBinding.runId || binding.agentId !== child.candidate.id
      || binding.asyncTaskId !== taskId || !(await authorizeDeepAgentRunBinding({ runId: binding.runId, principal: input.principal }))) return null;
    prepared.push({
      candidate: child.candidate,
      binding,
      taskId,
      bodyHash,
      payloadJson: JSON.stringify({ agentId: child.candidate.id, contextHash: bodyHash }),
    });
  }
  const now = Date.now();
  return db.transaction(async (tx) => {
    const parent = await tx.select().from(agentAsyncTasks).where(eq(agentAsyncTasks.id, input.parentTaskId)).limit(1);
    if (!parent[0] || parent[0].kind !== "deepagent_parent" || parent[0].status !== "running"
      || parent[0].runId !== input.parentBinding.runId) return null;
    const result = new Map<number, { binding: DeepAgentRunBinding; taskId: string }>();
    for (const entry of prepared) {
      const [existing] = await tx.select().from(agentAsyncTasks).where(eq(agentAsyncTasks.id, entry.taskId)).limit(1);
      if (existing) {
        if (existing.kind !== "deepagent_child" || existing.parentTaskId !== input.parentTaskId
          || existing.childAgentId !== entry.candidate.id
          || existing.payloadJson !== entry.payloadJson
          || existing.runId !== entry.binding.runId || existing.threadId !== entry.binding.threadId) return null;
      } else {
        await tx.insert(agentAsyncTasks).values({
          id: entry.taskId, kind: "deepagent_child", parentKey: input.parentTaskId,
          launchKey: `child:${entry.candidate.id}`, idempotencyKey: `child:${entry.candidate.id}`,
          bodyHash: entry.bodyHash, projectId: input.projectId, parentAgentId: input.ctoAgentId,
          childAgentId: entry.candidate.id, parentTaskId: input.parentTaskId, status: "queued",
          version: 0, attempt: 0, maxAttempts: 1, deadlineAt: parent[0].deadlineAt,
          resumeStatus: "none", createdAt: now, updatedAt: now, runId: entry.binding.runId,
          threadId: entry.binding.threadId, payloadJson: entry.payloadJson,
        });
        await tx.insert(agentAsyncTaskEvents).values({
          taskId: entry.taskId, sequence: 0, event: "sdlc.async.created", detail: "deepagent_child", createdAt: now,
        });
      }
      result.set(entry.candidate.id, { binding: entry.binding, taskId: entry.taskId });
    }
    return result;
  }, { behavior: "immediate" });
}

export async function candidateContext(input: {
  projectId: number;
  phase: SdlcPhaseKey;
  candidate: ProjectMemberCandidate;
  expectedModelId: number;
}): Promise<{ child: DelegationChildDTO; promptBlock: string } | null> {
  const [eligibleMember] = await db
    .select({ agentId: agents.id })
    .from(projectMembers)
    .innerJoin(projects, eq(projectMembers.projectId, projects.id))
    .innerJoin(agents, eq(projectMembers.agentId, agents.id))
    .where(and(
      eq(projectMembers.projectId, input.projectId),
      eq(projectMembers.agentId, input.candidate.id),
      isNull(projects.archivedAt),
      eq(agents.isRetired, false),
      eq(agents.isOwner, false),
    ))
    .limit(1);
  if (!eligibleMember) return null;
  const identity = await resolveDelegationPrincipal({ projectId: input.projectId, childAgentId: input.candidate.id });
  if (!identity.ok || identity.child.rank !== input.candidate.rank || identity.child.model?.id !== input.expectedModelId) return null;
  const context = await buildDelegationContext({
    projectId: input.projectId,
    childAgentId: input.candidate.id,
    brief: specialistContextBrief(input.phase, identity.child.rank),
  });
  if (!context.ok) return null;
  return { child: identity.child, promptBlock: context.value.promptBlock };
}

/**
 * Run the owner-bound DeepAgents reviewer for the single phase-artifact review surface. The
 * caller must have required real staff session access; this server-only function rechecks the
 * principal account, the project CTO, every specialist membership/rank/model, and the run
 * binding before any graph invocation.
 */
