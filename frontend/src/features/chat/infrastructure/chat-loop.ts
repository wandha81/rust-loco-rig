import "server-only";
import { randomUUID } from "node:crypto";
import type { ModelDTO } from "@/shared/model";
import { callProviderTurn, toolExchangeEntries, type ChatTurn, type ProviderTranscriptContent, type ProviderTranscriptMessage } from "@/ai/model/gateway";
import type { AiCallPromptComponents } from "@/features/telemetry";
import { advertisedTool, providerFamily, type AdvertisedTool, type ToolResultForProvider } from "@/platform/ai/tool-wire";
import { isKnownToolSource, type ToolPrincipal } from "@/ai/tools/policy";
import { decide } from "@/ai/tools/policy";
import { listTools } from "@/ai/tools/registry";
import { type JsonSchema, type RegisteredToolEntry } from "@/ai/tools/contracts";
import { registerPendingApprovalChat } from "@/features/approvals/server/store-actions";
import { connectInProcessMcpClient, type InProcessMcpClient } from "@/features/tooling/server/mcp-actions";
import type { ChatAvailableTool } from "../domain/chat-tool-suggestions";
import {
  MAX_PROVIDER_ROUNDS,
  MAX_TOOL_CALLS_PER_TURN,
  MAX_TOOL_RESULT_BYTES,
  budgetExceededNotice,
  pendingApprovalNotice,
  toolHarnessFlags,
} from "../domain/loop-contract";
import type { ToolLoopOutcome } from "@/features/tooling";

/**
 * The bounded provider/tool loop for one chat message (M2).
 *
 * Guarantees, all enforced here rather than by prompt wording:
 *   - Tools are advertised only when `TOOL_HARNESS_ENABLED=1` **and** `AI_TOOL_CALLS_ENABLED=1`
 *     and the provider speaks a supported wire format. Otherwise this module is never called.
 *   - A tool is only offered if the static policy allows it *and* it is risk `read`, or it is a
 *     mutation the policy allows behind approval. Denied capabilities are never advertised.
 *   - The principal is the bot loaded by the route from the database. Nothing from the model
 *     (name, id, source, session) is ever copied into a request.
 *   - At most `MAX_PROVIDER_ROUNDS` provider requests and `MAX_TOOL_CALLS_PER_TURN` tool calls.
 *     A budget that runs out returns a readable sentence, never an open-ended retry.
 *   - A malformed native call is refused in memory: it becomes a `failed` outcome, is reported
 *     back to the model as an error result where the turn has results to send, is never executed
 *     and is never persisted as a tool request (there is no request id to attach). Prose is never
 *     parsed into a call.
 *   - A mutation becomes `awaiting_approval` in the durable queue, exactly like any other tool
 *     caller. The turn tells the user what is pending; approval mail/Telegram and
 *     `/tool-approvals` are the decision surface, and the outcome is resumed into the chat.
 */

/** A fixed sentence: a provider failure never repeats the provider's own text. */
import { runOneCall, resultContent } from "./chat-loop-call";

const PROVIDER_FAILURE_NOTICE =
  "Tool calling stopped because the provider did not respond; the answer is incomplete.";

export interface ChatToolLoopSuccess {
  ok: true;
  /** Assistant text for the final round. */
  reply: string;
  /** A readable sentence about approvals or budget limits, when there is one. */
  notice: string | null;
  outcomes: ToolLoopOutcome[];
  /** Provider calls made, including the final text-only round. */
  rounds: number;
}

export type ChatToolLoopFailureReason =
  | "disabled"
  | "unsupported_provider"
  | "no_tools"
  | "mcp_error"
  | "provider_error";

export interface ChatToolLoopFailure {
  ok: false;
  /** Bounded message for the user; the provider's own error is not repeated verbatim. */
  notice: string;
  reason: ChatToolLoopFailureReason;
  outcomes: ToolLoopOutcome[];
}

export type ChatToolLoopResult = ChatToolLoopSuccess | ChatToolLoopFailure;

/**
 * Resolves the tools an agent can actually invoke in chat without opening an MCP session.
 * Used after text-first inference to decide whether tool suggestions should be offered.
 */
export async function resolveAvailableChatTools(input: {
  agentId: number;
  trustTier?: ToolPrincipal["trustTier"];
  grantedToolNames?: readonly string[];
}): Promise<ChatAvailableTool[]> {
  const flags = toolHarnessFlags(process.env);
  if (!flags.harness || !flags.aiToolCalls) return [];

  const principal: ToolPrincipal = {
    agentId: input.agentId,
    source: "ai",
    ...(input.trustTier ? { trustTier: input.trustTier } : {}),
  };
  const grantedSet = input.grantedToolNames ? new Set(input.grantedToolNames) : null;
  const available: ChatAvailableTool[] = [];

  for (const tool of listTools()) {
    if (grantedSet && !grantedSet.has(tool.name)) continue;
    const decision = decide(tool, principal, {});
    if (!decision.allowed) continue;
    if (tool.authorize) {
      const verdict = await tool.authorize(undefined, principal).catch(() => ({ ok: false as const, reason: "unavailable" }));
      if (!verdict.ok) continue;
    }
    const candidate = advertisedTool({
      name: tool.name,
      description: tool.description,
      inputJsonSchema: tool.inputJsonSchema,
    });
    if (!candidate) continue;
    available.push({
      name: tool.name,
      capability: tool.capability,
      risk: tool.risk,
      description: candidate.description,
    });
  }
  return available;
}

/**
 * The tools this bot may be offered at all.
 *
 * A tool is advertised only when the static policy allows it **and** its own authorization
 * predicate accepts this principal at the principal level (`args === undefined`). Tools the bot
 * could never actually run are therefore never dangled in front of the model.
 */
export async function advertiseToolsFor(principal: ToolPrincipal): Promise<AdvertisedTool[]> {
  const advertised: AdvertisedTool[] = [];
  for (const tool of listTools()) {
    const decision = decide(tool, principal, {});
    if (!decision.allowed) continue;
    if (tool.authorize) {
      const verdict = await tool.authorize(undefined, principal).catch(() => ({ ok: false as const, reason: "unavailable" }));
      if (!verdict.ok) continue;
    }
    // Approval-gated mutations are advertised too: the model may ask, the human decides.
    const candidate = advertisedTool({
      name: tool.name,
      description: tool.description,
      inputJsonSchema: tool.inputJsonSchema,
    });
    if (candidate) advertised.push(candidate);
  }
  return advertised;
}

/** A bounded JSON body for one tool result, so one call cannot exhaust the model's context. */
export interface RunChatToolLoopInput {
  model: ModelDTO;
  systemPrompt: string;
  turns: ChatTurn[];
  sessionId: string;
  agentId: number;
  agentName: string;
  defaultUserAgent?: string;
  promptComponents?: AiCallPromptComponents | null;
  /** Server-derived trust tier for owner-CEO direct chat. */
  trustTier?: ToolPrincipal["trustTier"];
  /**
   * Tool names granted to this chat by the configurable chat tool gate. Writes still queue for
   * approval; a grant only controls which tools may be advertised to this bot's chat.
   */
  grantedToolNames?: readonly string[];
  /** Injected for tests; production always uses the real provider call. */
  callTurn?: typeof callProviderTurn;
  /** Budget override, used by probes only. */
  budget?: { rounds?: number; calls?: number };
}

/**
 * Run the loop. Returns either the final assistant text plus a notice, or a bounded failure the
 * chat route turns into a local-assistant answer.
 */
export async function runChatToolLoop(input: RunChatToolLoopInput): Promise<ChatToolLoopResult> {
  const flags = toolHarnessFlags(process.env);
  if (!flags.harness || !flags.aiToolCalls) {
    return { ok: false, reason: "disabled", notice: "Tool calling is disabled for this workspace.", outcomes: [] };
  }
  const family = providerFamily(input.model.provider);
  if (!family) {
    return { ok: false, reason: "unsupported_provider", notice: `${input.model.label} does not support native tool calls, so this bot answered without tools.`, outcomes: [] };
  }

  const principal: ToolPrincipal = {
    agentId: input.agentId,
    source: "ai",
    ...(input.trustTier ? { trustTier: input.trustTier } : {}),
  };
  const turnId = randomUUID().replace(/-/g, "").slice(0, 24);
  const grantedToolNames = input.grantedToolNames ? new Set(input.grantedToolNames) : undefined;

  let mcp: InProcessMcpClient;
  try {
    mcp = await connectInProcessMcpClient({
      principal,
      allowedToolNames: grantedToolNames,
      turnId,
    });
  } catch {
    return { ok: false, reason: "mcp_error", notice: "The MCP tool session could not be opened; no tool ran.", outcomes: [] };
  }

  try {
    const catalog = await mcp.client.listTools();
    const tools = catalog.tools
      .map((tool) => advertisedTool({
        name: tool.name,
        description: tool.description ?? "",
        inputJsonSchema: tool.inputSchema as JsonSchema,
      }))
      .filter((tool): tool is AdvertisedTool => tool !== null);
    if (!tools.length) {
      return { ok: false, reason: "no_tools", notice: "No tool capability is enabled for this workspace.", outcomes: [] };
    }
    return await runConnectedChatToolLoop({
      input,
      principal,
      mcp,
      tools,
    });
  } catch {
    return { ok: false, reason: "mcp_error", notice: "The MCP tool session stopped safely; no additional tool ran.", outcomes: [] };
  } finally {
    await mcp.close().catch(() => undefined);
  }
}

async function runConnectedChatToolLoop(input: {
  input: RunChatToolLoopInput;
  principal: ToolPrincipal;
  mcp: InProcessMcpClient;
  tools: AdvertisedTool[];
}): Promise<ChatToolLoopResult> {
  const { input: loopInput, principal, mcp, tools } = input;
  const rounds = Math.max(1, Math.min(loopInput.budget?.rounds ?? MAX_PROVIDER_ROUNDS, MAX_PROVIDER_ROUNDS));
  const callBudget = Math.max(1, Math.min(loopInput.budget?.calls ?? MAX_TOOL_CALLS_PER_TURN, MAX_TOOL_CALLS_PER_TURN));
  const callTurn = loopInput.callTurn ?? callProviderTurn;
  const outcomes: ToolLoopOutcome[] = [];
  const extraMessages: ProviderTranscriptMessage[] = [];
  const extraContents: ProviderTranscriptContent[] = [];
  let toolCalls = 0;
  let text = "";
  let roundsUsed = 0;

  for (let round = 0; round < rounds; round++) {
    roundsUsed = round + 1;
    let result: Awaited<ReturnType<typeof callTurn>>;
    try {
      result = await callTurn({
        target: loopInput.model,
        modelId: loopInput.model.modelId,
        system: loopInput.systemPrompt,
        turns: loopInput.turns,
        sessionId: loopInput.sessionId,
        tools,
        extraMessages: extraMessages.length ? extraMessages : undefined,
        extraContents: extraContents.length ? extraContents : undefined,
        options: {
          defaultUserAgent: loopInput.defaultUserAgent,
          workflow: "chat",
          actorId: loopInput.agentId,
          actorName: loopInput.agentName,
          promptComponents: loopInput.promptComponents,
        },
      });
    } catch {
      // The provider's own error text is never repeated to the user or the log: it can echo the
      // request, internal detail or a secret. `ProviderCallError.responseBody` stays available to
      // opt-in telemetry only.
      return {
        ok: false,
        reason: "provider_error",
        notice: PROVIDER_FAILURE_NOTICE,
        outcomes,
      };
    }

    if (result.text) text = result.text;
    // Malformed calls are refused here, before any handler sees them.
    for (const malformed of result.turn.calls.filter((c) => !c.ok)) {
      if (!malformed.ok) outcomes.push({ name: malformed.name || "unknown", status: "failed", error: malformed.error });
    }
    if (!result.calls.length) {
      // No native tool call this round: the text is the answer, even if it looks like JSON.
      return {
        ok: true,
        reply: text,
        notice: outcomes.some((o) => o.status === "awaiting_approval" || o.status === "pending")
          ? pendingSummaryNotice(outcomes)
          : null,
        outcomes,
        rounds: roundsUsed,
      };
    }

    const resultsForProvider: ToolResultForProvider[] = [];
    let budgetBlocked = false;
    for (const call of result.calls) {
      if (toolCalls >= callBudget) {
        budgetBlocked = true;
        break;
      }
      toolCalls += 1;
      const outcome = await runOneCall({
        call,
        principal,
        mcp,
        sessionId: loopInput.sessionId,
        outcomes,
      });
      resultsForProvider.push({
        callId: call.callId,
        name: call.name,
        content: resultContent(outcome.payload),
        isError: outcome.isError,
      });
    }

    if (budgetBlocked) {
      outcomes.push({ name: "budget", status: "failed", error: budgetExceededNotice("calls") });
      return {
        ok: true,
        reply: `${text ? `${text}\n\n` : ""}${budgetExceededNotice("calls")}`.trim(),
        notice: budgetExceededNotice("calls"),
        outcomes,
        rounds: roundsUsed,
      };
    }

    // Feed the calls and their outcomes back to the same conversation. `toolExchangeEntries`
    // delegates to `formatToolExchange` in `ai-adapters.ts`, so each provider's wire shape is
    // defined in exactly one module and the loop never re-implements it.
    const exchange = toolExchangeEntries(loopInput.model.provider, { text, calls: result.calls }, resultsForProvider);
    extraMessages.push(...exchange.messages);
    extraContents.push(...exchange.contents);
    if (round === rounds - 1) {
      // The last permitted round only allowed provider requests; there is no room for another.
      return {
        ok: true,
        reply: `${text ? `${text}\n\n` : ""}${budgetExceededNotice("rounds")}`.trim(),
        notice: budgetExceededNotice("rounds"),
        outcomes,
        rounds: roundsUsed,
      };
    }
  }

  return {
    ok: true,
    reply: text || budgetExceededNotice("rounds"),
    notice: budgetExceededNotice("rounds"),
    outcomes,
    rounds: roundsUsed,
  };
}

function pendingSummaryNotice(outcomes: ToolLoopOutcome[]): string {
  const pending = outcomes.find((o) => o.status === "awaiting_approval" || o.status === "pending");
  if (!pending) return "";
  return pendingApprovalNotice(
    `${pending.name} is waiting for the workspace operator.`,
    pending.requestId ?? "",
    Boolean(pending.approvalEmailSent || pending.approvalTelegramSent),
  );
}

/**
 * Submit one call through the orchestrator and report a bounded outcome.
 *
 * A read runs inline (the orchestrator executes it). A mutation is persisted as
 * `awaiting_approval` and returns a `pending_approval` payload to the model; the request is then
 * mailed to the configured approvers.
 */
