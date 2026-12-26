import "server-only";
import { createHash } from "node:crypto";
import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { RunnableLambda, type RunnableConfig } from "@langchain/core/runnables";
import { createAgent, createMiddleware, modelCallLimitMiddleware } from "langchain";
import { createSubAgentMiddleware, type CompiledSubAgent } from "deepagents";
import { z } from "zod";
import { redactMemory } from "@/shared/redaction";
import { callProviderTurn } from "@/ai/model/gateway";
import type { ProviderModel } from "@/ai/model/gateway";
import {
  authorizeDeepAgentRunBinding,
  type DeepAgentRunBinding,
  type DeepAgentRunPrincipal,
} from "@/features/delegation/server/deepagent-actions";
import { OwnerBoundCheckpointSaver } from "@/features/delegation/server/deepagent-actions";
import {
  DeepAgentModelCallBudget,
  DeepAgentTaskCallLedger,
  MAX_DEEPAGENT_COORDINATOR_MODEL_CALLS,
  MAX_DEEPAGENT_CHILD_MODEL_CALLS,
  MAX_DEEPAGENT_RECURSION_STEPS,
  MAX_DEEPAGENT_RUN_WALLCLOCK_MS,
  MAX_DEEPAGENT_SPECIALISTS,
  MAX_DEEPAGENT_TASK_CALLS_PER_RUN,
} from "@/platform/ai/report-guard";
import { RimoraProviderChatModel } from "@/platform/ai/provider-model";
import { getAiTraceSpanStore } from "@/platform/ai/span-context";
import { composeAiTraceSpanInference } from "@/ai/tracing/inference";
import { Semaphore } from "./semaphore";

import { asRecord, safeToolMessage, sameRunBinding, sanitizeTaskOutput, successfulTaskOutput, textOf } from "./report-graph-messages";
import { COORDINATOR_SYSTEM_PROMPT, specialistSystemPrompt } from "./report-graph-prompts";
import type { DeepAgentSpecialistConfig } from "./report-graph-prompts";
import { createLogger } from "@/platform/logging/logger";

const serverLog = createLogger("features.delivery.infrastructure.deepagent.report-graph");
export type { DeepAgentSpecialistConfig } from "./report-graph-prompts";

const REVIEW_OUTPUT_MAX_BYTES = 16_384;
const REVIEW_SUMMARY_MAX = 240;
const REVIEW_BODY_MAX = 1_800;
const ADVISORY_DISCLAIMER = "Advisory only — not an approval or phase decision.";


const reviewOutputSchema = z.object({
  summary: z.string().trim().min(1).max(REVIEW_SUMMARY_MAX),
  body: z.string().trim().min(40).max(REVIEW_BODY_MAX),
}).strict();

export interface DeepAgentCoordinatorConfig {
  agentId: number;
  name: string;
  model: ProviderModel;
}

export interface DeepAgentChildTaskLifecycle {
  claim(input: { taskId: string; childType: string; assignmentHash: string }): Promise<
    | { ok: true; token: string; replayResult: string | null }
    | { ok: false; code: string }
  >;
  complete(input: { taskId: string; token: string; resultJson: string }): Promise<boolean>;
  fail(input: { taskId: string; token: string; code: "executor_failure" | "deadline" | "not_authorized" }): Promise<void>;
}

export interface DeepAgentReportGraphConfig {
  binding: DeepAgentRunBinding;
  principal: DeepAgentRunPrincipal;
  /** Rechecks the owner session and active CTO before the graph and before every coordinator call. */
  authorizeRun: () => Promise<boolean>;
  coordinator: DeepAgentCoordinatorConfig;
  specialists: readonly DeepAgentSpecialistConfig[];
  defaultUserAgent?: string;
  durableChildTasks?: DeepAgentChildTaskLifecycle;
  asyncParentTaskId?: string;
}

function buildDeepAgentReportGraph(config: DeepAgentReportGraphConfig) {
  if (!config.binding || !config.binding.runId || !config.binding.threadId
    || !config.principal || typeof config.authorizeRun !== "function"
    || !Array.isArray(config.specialists) || config.specialists.length < 1 || config.specialists.length > MAX_DEEPAGENT_SPECIALISTS
    || config.specialists.some((specialist) => specialist.name.length > 64 || typeof specialist.authorizeCall !== "function")
    || new Set(config.specialists.map((specialist) => specialist.name)).size !== config.specialists.length) {
    throw new TypeError("The DeepAgents report graph requires a valid owner binding and bounded specialists.");
  }
  const allowedChildTypes = config.specialists.map((specialist) => specialist.name);
  const taskLedger = new DeepAgentTaskCallLedger(allowedChildTypes);
  const callBudget = new DeepAgentModelCallBudget({
    coordinatorAgentId: config.coordinator.agentId,
    childAgentIds: config.specialists.map((specialist) => specialist.agentId),
  });
  const childSemaphore = new Semaphore(2);
  const coordinator = new RimoraProviderChatModel({
    callProviderTurn,
    target: config.coordinator.model,
    actorId: config.coordinator.agentId,
    actorName: config.coordinator.name,
    sessionId: config.binding.runId,
    defaultUserAgent: config.defaultUserAgent,
    workflow: "sdlc_report",
    callBudget,
    correlation: {
      delegationRunId: config.binding.runId,
      agentTaskId: config.asyncParentTaskId ?? null,
      runId: config.binding.runId,
    },
    taskLedger,
    allowedChildTypes,
    authorizeCall: config.authorizeRun,
    // Design B: correlation channel only inside an active span session (flag off → undefined).
    tracing: composeAiTraceSpanInference(undefined),
  });

  const subagents: CompiledSubAgent[] = config.specialists.map((specialist) => {
    const model = new RimoraProviderChatModel({
      callProviderTurn,
      target: specialist.model,
      actorId: specialist.agentId,
      actorName: specialist.agentName,
      sessionId: specialist.binding?.runId ?? config.binding.runId,
      defaultUserAgent: config.defaultUserAgent,
      workflow: "sdlc_report",
      callBudget,
      correlation: {
        delegationRunId: config.binding.runId,
        agentTaskId: specialist.asyncTaskId ?? null,
        runId: specialist.binding?.runId ?? config.binding.runId,
      },
      authorizeCall: specialist.authorizeCall,
      allowedToolNames: specialist.allowedToolNames,
      boundTools: [],
      tracing: composeAiTraceSpanInference(undefined),
    });
    const childCheckpointer = specialist.binding && specialist.principal
      ? new OwnerBoundCheckpointSaver(specialist.binding, specialist.principal)
      : undefined;
    const childAgent = createAgent({
      name: specialist.name,
      model,
      tools: specialist.tools ?? [],
      systemPrompt: specialistSystemPrompt(specialist),
      middleware: [modelCallLimitMiddleware({
        runLimit: MAX_DEEPAGENT_CHILD_MODEL_CALLS,
        threadLimit: MAX_DEEPAGENT_CHILD_MODEL_CALLS,
        exitBehavior: "error",
      })],
      ...(childCheckpointer ? { checkpointer: childCheckpointer } : {}),
    });
    const runnable = new RunnableLambda({
      func: (state: unknown, runConfig?: RunnableConfig) => {
        if (!specialist.binding) {
          return childAgent.invoke(state as Parameters<typeof childAgent.invoke>[0], runConfig);
        }
        // LangGraph injects the parent graph's saver into nested runnable configs. Remove
        // that inherited private binding so this isolated child uses its own owner-bound saver.
        // LangGraph's nested runnable context otherwise injects the parent saver. Explicitly
        // bind the isolated child graph to its own server-owned saver and thread.
        return childAgent.invoke(
          state as Parameters<typeof childAgent.invoke>[0],
          {
            configurable: {
              thread_id: specialist.binding.threadId,
              checkpoint_ns: "",
              __pregel_checkpointer: childCheckpointer,
            },
          },
        );
      },
    });
    return { name: specialist.name, description: specialist.description.slice(0, 200), runnable, mode: "isolated" };
  });

  const deepAgentsMiddleware = createSubAgentMiddleware({
    defaultModel: coordinator,
    defaultTools: [],
    defaultMiddleware: [],
    generalPurposeMiddleware: [],
    generalPurposeAgent: false,
    subagents,
  });

  const taskGuardMiddleware = createMiddleware({
    name: "rimoraDeepAgentTaskGuard",
    wrapToolCall: async (request, handler) => {
      if (request.toolCall.name !== "task" || typeof request.toolCall.id !== "string") {
        throw new Error("Only a valid graph-local DeepAgents task call is permitted.");
      }
      const callId = request.toolCall.id;
      const reserved = taskLedger.consumeToolCall(callId, request.toolCall.args);
      if (!(await config.authorizeRun())) {
        throw new Error("The DeepAgents report run was no longer authorized.");
      }
      const specialist = config.specialists.find((entry) => entry.name === reserved.childType);
      if (!specialist || !(await specialist.authorizeCall())) {
        throw new Error("The requested specialist is no longer authorized for this project.");
      }
      const durableTaskId = config.durableChildTasks ? specialist.asyncTaskId : null;
      if (config.durableChildTasks && !durableTaskId) throw new Error("The durable child task binding is missing.");
      const safeRequest = {
        ...request,
        toolCall: {
          ...request.toolCall,
          args: { description: reserved.description, subagent_type: reserved.childType },
        },
      };
      return childSemaphore.run(async () => {
      const lifecycle = config.durableChildTasks;
      const taskId = durableTaskId;
      let childToken: string | null = null;
      if (lifecycle) {
        if (!taskId) throw new Error("The durable child task binding is missing.");
        const assignmentHash = createHash("sha256").update(reserved.description).digest("hex");
        const claimed = await lifecycle.claim({ taskId, childType: reserved.childType, assignmentHash });
        if (!claimed.ok) throw new Error("The durable child task could not be claimed.");
        if (claimed.replayResult !== null) {
          const replayed = safeToolMessage(new ToolMessage({
            content: claimed.replayResult,
            tool_call_id: callId,
            name: "task",
            status: "success",
          }), callId);
          if (replayed.status !== "success") throw new Error("The persisted child result failed validation.");
          taskLedger.markTaskCompleted(reserved.childType);
          return replayed;
        }
        childToken = claimed.token;
      }
      try {
        const output = await handler(safeRequest);
        const sanitized = sanitizeTaskOutput(output, callId);
        if (successfulTaskOutput(sanitized)) {
          if (lifecycle && childToken && taskId) {
            const message = ToolMessage.isInstance(sanitized)
              ? sanitized
              : (() => {
                  const update = asRecord(sanitized.update);
                  return update && Array.isArray(update.messages) && ToolMessage.isInstance(update.messages[0])
                    ? update.messages[0] : null;
                })();
            if (!message || !(await lifecycle.complete({ taskId, token: childToken, resultJson: message.content as string }))) {
              throw new Error("The durable child result could not be committed.");
            }
          }
          taskLedger.markTaskCompleted(reserved.childType);
        } else if (lifecycle && childToken && taskId) {
          await lifecycle.fail({ taskId, token: childToken, code: "executor_failure" });
        }
        return sanitized;
      } catch (error) {
        if (lifecycle && childToken && taskId) {
          await lifecycle.fail({ taskId, token: childToken, code: "executor_failure" });
        }
        throw error;
      }
      });
    },
  });

  const checkpointer = new OwnerBoundCheckpointSaver(config.binding, config.principal);
  const agent = createAgent({
    name: "rimora-cto-deepagents-report-review",
    model: coordinator,
    tools: [],
    systemPrompt: COORDINATOR_SYSTEM_PROMPT,
    middleware: [
      deepAgentsMiddleware,
      taskGuardMiddleware,
      modelCallLimitMiddleware({
        runLimit: MAX_DEEPAGENT_COORDINATOR_MODEL_CALLS,
        threadLimit: MAX_DEEPAGENT_COORDINATOR_MODEL_CALLS,
        exitBehavior: "error",
      }),
    ],
    checkpointer,
  });
  return { agent, taskLedger, callBudget };
}

export interface DeepAgentReviewOutput {
  summary: string;
  body: string;
}

/** Run one bounded foreground report review, persisting only through the owner-bound saver. */
export async function runDeepAgentReportReview(input: {
  config: DeepAgentReportGraphConfig;
  reviewBrief: string;
}): Promise<DeepAgentReviewOutput | null> {
  if (!input || typeof input.reviewBrief !== "string" || !input.reviewBrief.trim()
    || Buffer.byteLength(input.reviewBrief, "utf8") > 8_192) return null;
  try {
    const authorizedBinding = await authorizeDeepAgentRunBinding({
      runId: input.config.binding.runId,
      principal: input.config.principal,
    });
    if (!authorizedBinding || !sameRunBinding(authorizedBinding, input.config.binding)
      || !(await input.config.authorizeRun())) return null;
    const { agent, taskLedger } = buildDeepAgentReportGraph({ ...input.config, binding: authorizedBinding });
    // Design B: register the request-local span writer exactly once on the root
    // runnable config when the flag is on; nested runs inherit it through LangChain's
    // callback context. Flag off: the config is unchanged.
    const spanHandler = getAiTraceSpanStore()?.session.handler;
    const result = await agent.invoke(
      { messages: [new HumanMessage({ content: input.reviewBrief })] },
      {
        configurable: { thread_id: authorizedBinding.threadId },
        recursionLimit: MAX_DEEPAGENT_RECURSION_STEPS,
        signal: AbortSignal.timeout(MAX_DEEPAGENT_RUN_WALLCLOCK_MS),
        ...(spanHandler ? { callbacks: [spanHandler] } : {}),
      },
    );
    // The report is labeled CTO-and-specialist review only when at least one child completed
    // with a validated, sanitized findings payload. A coordinator-only response falls back.
    if (taskLedger.completedTaskCount < 1) return null;
    const messages = Array.isArray(result.messages) ? result.messages : [];
    const final = [...messages].reverse().find((message) => AIMessage.isInstance(message) && !message.tool_calls?.length);
    if (!final || !AIMessage.isInstance(final)) return null;
    const content = textOf(final);
    if (Buffer.byteLength(content, "utf8") > REVIEW_OUTPUT_MAX_BYTES) return null;
    let decoded: unknown;
    try {
      decoded = JSON.parse(content);
    } catch {
      return null;
    }
    const validated = reviewOutputSchema.safeParse(decoded);
    if (!validated.success) return null;
    const summary = redactMemory(validated.data.summary)
      .replace(/[\x00-\x1F\x7F]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, REVIEW_SUMMARY_MAX);
    const bodyText = redactMemory(validated.data.body)
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
      .replace(/\r/g, "")
      .trim();
    if (!summary || bodyText.length < 40) return null;
    const body = `${ADVISORY_DISCLAIMER}\n\n${bodyText}`.slice(0, 2_000);
    return { summary, body };
  } catch (error) {
    // The report action falls back to the deterministic local review. Never log model prompts,
    // provider responses, secrets, or checkpoint payloads.
    serverLog.warn("deepagents_sdlc_report_review_did_not_complete", { error: error instanceof Error ? error.stack : "unknown" });
    return null;
  }
}

/** Test-only contract constants are exported so the locked package surface can be pinned. */
export const DEEPAGENT_REPORT_TOOL_CONTRACT = Object.freeze({
  allowedParentTools: ["task"] as const,
  childTools: [] as const,
  generalPurposeAgent: false,
  maxSpecialists: MAX_DEEPAGENT_SPECIALISTS,
  maxTaskCalls: MAX_DEEPAGENT_TASK_CALLS_PER_RUN,
  maxTaskBytes: 8_192,
  maxRunModelCalls: 13,
  recursionLimit: MAX_DEEPAGENT_RECURSION_STEPS,
});
