import { loadModelPlaybook } from "@/features/delivery/server/harness-actions";
import { loadSkillPlaybookPointers } from "@/features/delivery/server/harness-actions";
import { callProvider, type ChatTurn } from "@/ai/model/gateway";
import { recordNoKeyAiCall } from "@/features/telemetry";
import { safeErrorCategory } from "@/features/telemetry";
import { resolveKey } from "@/platform/ai/request-shaping";
import { buildStaffChatSystemPrompt, localStaffChatAnswer } from "@/features/chat";;
import { providerFamily } from "@/platform/ai/tool-wire";
import { resolveAvailableChatTools, runChatToolLoop } from "../infrastructure/chat-loop";
import { getGrantedChatToolNamesForRank } from "../infrastructure/chat-tool-gates";
import {
  preferredToolPromptHint,
  suggestChatTools,
  toolSuggestionPromptHint,
  type ChatAvailableTool,
  type ChatSuggestedTool,
} from "../domain/chat-tool-suggestions";
import { toolHarnessFlags } from "../domain/loop-contract";
import { type ToolLoopOutcome } from "@/features/tooling";
import { hasNoToolsDirective } from "@/features/chat";;
import { PROVIDER_LABEL } from "@/shared/model";
import type { ChatDecisionContextDTO } from "../domain/chat-dto";
import type { StaffAccess } from "@/features/identity";
import type { ChatTurnSession } from "../application/chat-turn";
import type { ChatMessageRow } from "../infrastructure/messages";
import type { StaffChatReadModel } from "../infrastructure/staff-post-read-model";

import { createLogger } from "@/platform/logging/logger";
import { envValue } from "@/platform/config/env";
import { envSnapshot } from "@/platform/config/env";
import { skillsDisclosureEnabled } from "@/features/knowledge";

const serverLog = createLogger("features.chat.server.chat-turn-generation");
/**
 * Provider/tool generation for one staff chat turn, extracted verbatim from the former
 * `POST` handler (WP1 decomposition so the HTTP entry stays a thin adapter under the
 * 80-line function rule without a legacy ceiling). Session principal rules and prompt
 * inputs arrive prepared in the context; this module only produces the reply draft.
 */
export interface StaffTurnContext {
  readModel: StaffChatReadModel;
  session: ChatTurnSession;
  decisionContext: ChatDecisionContextDTO;
  memory: string;
  masterPrompt: string;
  steer: string;
  directive: string;
  contextBlock: string;
  recentHistory: ChatMessageRow[];
  message: string;
  visitorName: string;
  useToolsRequested: boolean;
  preferredToolRaw: string;
  access: StaffAccess;
}

/** Bounded per-turn outcomes; the client shows a line, never the payloads. */
export interface StaffTurnDraft {
  reply: string;
  source: "model" | "local";
  sourceLabel: string;
  notice: string | null;
  toolOutcomes: ToolLoopOutcome[];
  availableTools: ChatAvailableTool[];
  suggestedTools: ChatSuggestedTool[];
  ranToolLoop: boolean;
}

function createStaffTurnDraft(): StaffTurnDraft {
  return {
    reply: "",
    source: "local",
    sourceLabel: "Local assistant",
    notice: null,
    toolOutcomes: [],
    availableTools: [],
    suggestedTools: [],
    ranToolLoop: false,
  };
}

interface ResolvedStaffTools {
  shouldRunTools: boolean;
  isOperatorDirectChat: boolean;
  rankGrantedToolNames: string[] | null;
  preferredTool: string;
}

async function resolveStaffTools(
  ctx: StaffTurnContext,
  draft: StaffTurnDraft,
): Promise<ResolvedStaffTools> {
  const { agent } = ctx.readModel;
  const model = ctx.readModel.model;
  const isCtoChat = agent.rank === "cto";
  // Operator-direct chats (owner-CEO and CTO) are trusted tool users: attach the
  // available tools by default instead of requiring an explicit opt-in. Writes still
  // queue for a durable human approval, and an explicit "no tools" directive wins.
  const isOperatorDirectChat = (agent.rank === "ceo" && agent.isOwner === true) || isCtoChat;
  const rankGrantedToolNames = isOperatorDirectChat
    ? null
    : [...(await getGrantedChatToolNamesForRank(agent.rank))];
  const hasToolPermission = isOperatorDirectChat || (rankGrantedToolNames?.length ?? 0) > 0;
  if (hasToolPermission && model && providerFamily(model.provider) !== null) {
    draft.availableTools = await resolveAvailableChatTools({
      agentId: agent.id,
      trustTier: isOperatorDirectChat ? "operator_direct" : "standard",
      ...(rankGrantedToolNames ? { grantedToolNames: rankGrantedToolNames } : {}),
    });
  }
  const shouldRunTools = draft.availableTools.length > 0 && (ctx.useToolsRequested || isOperatorDirectChat);
  const preferredTool = draft.availableTools.some((tool) => tool.name === ctx.preferredToolRaw) ? ctx.preferredToolRaw : "";
  return { shouldRunTools, isOperatorDirectChat, rankGrantedToolNames, preferredTool };
}

async function runStaffToolLoop(
  ctx: StaffTurnContext,
  draft: StaffTurnDraft,
  baseSystemPrompt: string,
  turns: ChatTurn[],
  resolvedTools: ResolvedStaffTools,
): Promise<void> {
  const { agent, model, defaultUserAgent } = ctx.readModel;
  if (!model) return;
  draft.ranToolLoop = true;
  const toolSystemPrompt = resolvedTools.preferredTool
    ? `${baseSystemPrompt}\n${preferredToolPromptHint(resolvedTools.preferredTool)}`
    : baseSystemPrompt;
  const loop = await runChatToolLoop({
    model,
    systemPrompt: toolSystemPrompt,
    turns,
    sessionId: ctx.session.sessionId,
    agentId: agent.id,
    agentName: agent.name,
    defaultUserAgent,
    promptComponents: {
      systemChars: toolSystemPrompt.length,
      contextChars: ctx.contextBlock.length,
      historyChars: ctx.recentHistory.reduce((sum, h) => sum + h.content.length, 0),
      userTurnChars: ctx.message.length,
      totalChars: toolSystemPrompt.length + turns.reduce((sum, turn) => sum + turn.content.length, 0),
    },
    trustTier: resolvedTools.isOperatorDirectChat ? ("operator_direct" as const) : ("standard" as const),
    ...(resolvedTools.rankGrantedToolNames ? { grantedToolNames: resolvedTools.rankGrantedToolNames } : {}),
  });
  if (loop.ok) {
    draft.reply = loop.reply;
    draft.toolOutcomes = loop.outcomes;
    draft.source = "model";
    draft.sourceLabel = model.label;
    // A pending approval or an exhausted budget is stated to the user in its own line,
    // separate from the model's answer.
    draft.notice = loop.notice;
  } else if (loop.reason === "provider_error") {
    // Provider failure inside the tool loop falls back to the local assistant.
    throw new Error(loop.notice);
  } else {
    // Tools were unavailable before calling the provider; fall through to plain text inference.
    draft.ranToolLoop = false;
    draft.notice = loop.notice;
  }
}

async function runStaffTextInference(
  ctx: StaffTurnContext,
  draft: StaffTurnDraft,
  baseSystemPrompt: string,
  turns: ChatTurn[],
): Promise<void> {
  const { agent, model, defaultUserAgent } = ctx.readModel;
  if (!model) return;
  const message = ctx.message;
  const noToolsActive = hasNoToolsDirective(ctx.steer, ctx.directive, message);
  const textPromptHint = !draft.ranToolLoop && draft.availableTools.length > 0
    ? toolSuggestionPromptHint(draft.availableTools)
    : "";
  const textSystemPrompt = textPromptHint
    ? `${baseSystemPrompt}\n${textPromptHint}`
    : baseSystemPrompt;
  const excerpt = !noToolsActive && !draft.ranToolLoop && !ctx.useToolsRequested && !ctx.visitorName
    ? await loadModelPlaybook({ message, agent, threadId: ctx.session.sessionId, sessionOwnerId: ctx.session.ownerId,
      staffAgentId: ctx.access.mode === "session" ? ctx.access.session.agent.id : null })
    : null;
  const textTurns = excerpt ? [...turns.slice(0, -1), { role: "user" as const, content: message + excerpt }] : turns;
  // Character counts per layer, so a large prompt can be traced to the block that grew it.
  // Estimates for diagnostics — token counts come from the provider only.
  const promptComponents = {
    systemChars: textSystemPrompt.length,
    contextChars: ctx.contextBlock.length,
    historyChars: ctx.recentHistory.reduce((sum, h) => sum + h.content.length, 0),
    userTurnChars: message.length + (excerpt?.length ?? 0),
    totalChars: textSystemPrompt.length + textTurns.reduce((sum, turn) => sum + turn.content.length, 0),
  };
  draft.reply = await callProvider(
    model,
    model.modelId,
    textSystemPrompt,
    textTurns,
    ctx.session.sessionId,
    {
      defaultUserAgent,
      workflow: "chat",
      actorId: agent.id,
      actorName: agent.name,
      promptComponents,
    },
  );
  draft.source = "model";
  draft.sourceLabel = model.label;
  if (!draft.ranToolLoop && draft.availableTools.length > 0) {
    draft.suggestedTools = suggestChatTools({ message, reply: draft.reply, availableTools: draft.availableTools });
  }
}

/**
 * Produces the reply draft for one prepared staff turn. Provider failures fall back
 * to the local assistant with a category-only log line, exactly as the former
 * inline handler behaved.
 */
export async function generateStaffReply(ctx: StaffTurnContext): Promise<StaffTurnDraft> {
  const draft = createStaffTurnDraft();
  const { agent, model, skills, contexts, sharedNotes, tasks } = ctx.readModel;
  const message = ctx.message;
  const isCtoChat = agent.rank === "cto";
  const ctoWantsRasqLink = isCtoChat && (/\btest\b/i.test(message) || /\brasq[- ]?ai\b/i.test(message));
  const noToolsActive = hasNoToolsDirective(ctx.steer, ctx.directive, message);

  if (model && resolveKey(model)) {
    const baseSystemPrompt = buildStaffChatSystemPrompt({
      discloseSkills: skillsDisclosureEnabled(envSnapshot()),
      agent, skills, contexts, sharedNotes, tasks, visitorName: ctx.visitorName || undefined,
      memory: ctx.memory, masterPrompt: ctx.masterPrompt, directive: ctx.directive, steer: ctx.steer,
      decisionContext: ctx.decisionContext, question: message,
      playbooks: await loadSkillPlaybookPointers(agent.id, agent.rank),
    });
    const turnList: ChatTurn[] = [
      ...ctx.recentHistory.map((h) => ({ role: h.role === "assistant" ? ("assistant" as const) : ("user" as const), content: h.content })),
      { role: "user", content: message },
    ];
    const flags = toolHarnessFlags(process.env);
    try {
      // Agent chat runs text inference first by default. Tools are advertised only when the user
      // explicitly opts in (`useTools: true`), and never when "no tools" is present in the steer,
      // directive, or user message. Mutations then queue for a durable human approval.
      if (noToolsActive) {
        if (ctx.useToolsRequested) {
          draft.notice = 'Tools were skipped because "no tools" is active for this conversation.';
        }
      } else if (flags.harness && flags.aiToolCalls) {
        const resolvedTools = await resolveStaffTools(ctx, draft);
        if (resolvedTools.shouldRunTools) {
          await runStaffToolLoop(ctx, draft, baseSystemPrompt, turnList, resolvedTools);
        }
      }
      if (draft.source === "local") {
        await runStaffTextInference(ctx, draft, baseSystemPrompt, turnList);
      }
    } catch (err) {
      // Only a category: the provider's own message can echo the request or internal detail.
      serverLog.error("chat_provider_call_failed", { detail: `chat provider call failed (${model.provider}/${model.modelId}: ${safeErrorCategory(err)})` });
      draft.notice = `${model.label} did not respond, so the local assistant answered from role, skills, assigned work, and scoped notes.`;
    }
  } else if (model) {
    draft.notice = `No ${PROVIDER_LABEL[model.provider]} API key is configured, so the local assistant answered from role, skills, assigned work, and scoped notes.`;
    // The call never left the building, but the assignment is real, so it is still recorded:
    // a bot pointing at an unreachable model is an operational fact, not a silent no-op.
    void recordNoKeyAiCall({
      provider: model.provider,
      modelId: model.modelId,
      workflow: "chat",
      actorId: agent.id,
      actorName: agent.name,
      promptComponents: { contextChars: ctx.contextBlock.length, userTurnChars: message.length },
    });
  } else {
    draft.notice = "No model is assigned to this bot, so the local assistant answered from role, skills, assigned work, and scoped notes.";
  }

  if (draft.source === "local") {
    draft.reply = localStaffChatAnswer({ question: message, agent, skills, tasks, visitorName: ctx.visitorName || undefined, decisionContext: ctx.decisionContext });
  }
  if (ctoWantsRasqLink) {
    const rasqEndpoint = envValue("TOOL_RASQ_AI_ENDPOINT")?.trim();
    if (rasqEndpoint) {
      draft.reply = `${draft.reply}\n\nRASQ-AI web apps: ${rasqEndpoint}`;
    }
  }
  return draft;
}
