import "server-only";
import { AIMessage, HumanMessage } from "@langchain/core/messages";
import { createAgent, modelCallLimitMiddleware } from "langchain";
import { callProviderTurn } from "@/ai/model/gateway";
import type { ProviderModel } from "@/ai/model/gateway";
import { RimoraProviderChatModel } from "@/platform/ai/provider-model";
import { DeepAgentModelCallBudget } from "@/platform/ai/report-guard";
import { startMeetingParticipantSpan, type MeetingWorkflowTracing } from "./workflow-trace";
import { composeAiTraceSpanInference } from "@/ai/tracing/inference";

/**
 * DeepAgents participant runtime for meetings.
 *
 * Each participant turn runs as its own isolated DeepAgents subagent: a `createAgent` graph
 * over `RimoraProviderChatModel`, with no tools, its own model/key and its own bounded budget.
 * The meeting supervisor graph remains the coordinator that decides who speaks; when a
 * `createSubAgentMiddleware` coordinator is introduced, these are exactly the compiled
 * subagents it dispatches through the `task` tool.
 *
 * A turn is bounded twice: `modelCallLimitMiddleware` for the graph's own model calls, and a
 * per-turn `DeepAgentModelCallBudget`. Cumulative meeting caps stay in `meeting-graph.ts`.
 */

export interface MeetingSubAgentSpec {
  agentId: number;
  name: string;
  /** Built from the participant's own identity, rank and the meeting context. */
  systemPrompt: string;
  model: ProviderModel;
}

export interface MeetingSubAgentRuntimeConfig {
  participants: readonly MeetingSubAgentSpec[];
  defaultUserAgent?: string;
  /** Re-checks that the participant is still authorised immediately before the call. */
  authorizeCall?: (agentId: number) => Promise<boolean>;
  maxModelCallsPerTurn?: number;
  /** Explicitly injected tracing only; never derived from participant data. */
  tracing?: MeetingWorkflowTracing;
}

export interface MeetingSubAgentRuntime {
  /** One isolated participant turn; null on refusal, no reply or failure. */
  run(agentId: number, brief: string): Promise<string | null>;
}

export const MAX_TURN_MODEL_CALLS = 2;
export const MAX_TURN_TEXT = 4_000;
export const MAX_TURN_BRIEF = 8_000;

export function createMeetingSubAgentRuntime(config: MeetingSubAgentRuntimeConfig): MeetingSubAgentRuntime {
  const byId = new Map(config.participants.map((participant) => [participant.agentId, participant]));
  const maxCalls = Math.max(1, Math.trunc(config.maxModelCallsPerTurn ?? MAX_TURN_MODEL_CALLS));

  return {
    async run(agentId: number, brief: string): Promise<string | null> {
      const participant = byId.get(agentId);
      if (!participant) return null;
      if (config.authorizeCall && !(await config.authorizeCall(agentId).catch(() => false))) return null;

      const span = startMeetingParticipantSpan(config.tracing);
      try {
        // Per-turn budget: the graph owns cumulative turns, so this invocation only bounds
        // itself. A participant has no child tasks.
        const budget = new DeepAgentModelCallBudget({ coordinatorAgentId: agentId, childAgentIds: [] });
        const model = new RimoraProviderChatModel({
          callProviderTurn,
          target: participant.model,
          actorId: agentId,
          actorName: participant.name,
          sessionId: `meeting-${agentId}-${Date.now()}`,
          defaultUserAgent: config.defaultUserAgent,
          workflow: "meeting",
          tracing: composeAiTraceSpanInference(span.inference),
          callBudget: budget,
          authorizeCall: async () => true,
          boundTools: [],
        });
        const agent = createAgent({
          name: `participant-${agentId}`,
          model,
          tools: [],
          systemPrompt: participant.systemPrompt,
          middleware: [
            modelCallLimitMiddleware({ runLimit: maxCalls, threadLimit: maxCalls, exitBehavior: "end" }),
          ],
        });

        try {
          const result = await agent.invoke({ messages: [new HumanMessage(brief.slice(0, MAX_TURN_BRIEF))] });
          const messages = (result as { messages?: unknown[] }).messages ?? [];
          for (let index = messages.length - 1; index >= 0; index--) {
            const message = messages[index];
            if (!AIMessage.isInstance(message)) continue;
            const text = typeof message.content === "string" ? message.content : "";
            if (text.trim()) return text.trim().slice(0, MAX_TURN_TEXT);
          }
          return null;
        } catch {
          // A participant failure is a missing turn, never a failed meeting.
          span.error();
          return null;
        }
      } finally { span.end(); }
    },
  };
}
