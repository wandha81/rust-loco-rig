/**
 * Staff chat HTTP composition (WP1): the route stays a thin delivery adapter over
 * `getStaffChat`/`postStaffChat` here; session/principal rules live in the chat
 * domain/application/infrastructure layers, and provider/tool generation lives in
 * `chat-turn-generation.ts`.
 */
import { NextResponse } from "next/server";
import { agentRosterRepository, getBotDirective, getOwnerId } from "@/features/agents";
import { rateLimitKey, takeRateLimitSlot, type StaffAccess } from "@/features/identity";
import { staffApiAccess } from "@/features/identity";
import { readBoundedRequestText, RequestBodyTooLarge } from "@/platform/http/request-body";
import { staffChatContextBlock } from "@/features/chat";;
import { chatDecisionContext } from "./decision-context";;
import { resolveChatDecisions } from "../infrastructure/chat-decisions";;
import { describeToolOutcomes } from "@/features/tooling";
import { hasNoToolsDirective } from "@/features/chat";;
import { ChatVerifiedActions } from "@/features/chat";;
import type { ChatMessageDTO, ChatVerifiedDecision } from "../domain/chat-dto";
import { chatMessageRepository, type ChatMessageRow } from "../infrastructure/messages";
import { chatDeepLinkRepository } from "../infrastructure/deep-links";
import { staffChatReadRepository } from "../infrastructure/staff-post-read-model";
import { getConversationMemory, getMasterPrompt, refreshConversationMemory } from "../infrastructure/chat-context";
import { ensureChatSession, listChatSessions } from "../infrastructure/chat-sessions";
import { isSessionKey } from "../domain/session";
import { beginStaffChatTurn } from "../application/chat-turn";
import { collectChatDeepLinkTokens, parseChatDeepLinkToken, resolveChatDeepLinks } from "../domain/deep-links";
import { generateStaffReply, type StaffTurnContext, type StaffTurnDraft } from "./chat-turn-generation";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.chat.server.chat-api");
async function allowed(identity: string): Promise<boolean> {
  try {
    return (await takeRateLimitSlot({ scope: "staff-chat", identity, limit: 20 })).allowed;
  } catch {
    return false;
  }
}

function toDTO(
  row: ChatMessageRow,
  verifiedActions?: ChatVerifiedActions,
  verifiedDecisions?: Record<string, ChatVerifiedDecision>,
): ChatMessageDTO {
  return {
    id: row.id,
    role: row.role === "assistant" ? "assistant" : "user",
    content: row.content,
    source: row.source === "model" ? "model" : row.source === "local" ? "local" : "user",
    sourceLabel: row.sourceLabel,
    createdAt: row.createdAt.toISOString(),
    ...(verifiedActions && Object.keys(verifiedActions).length ? { verifiedActions } : {}),
    ...(verifiedDecisions && Object.keys(verifiedDecisions).length ? { verifiedDecisions } : {}),
  };
}

/**
 * Resolves record-specific markers from live rows for this owner and bot. Only called when a reply
 * actually contains a typed marker; the map is never accepted from a request body.
 */
async function verifiedActionsFor({
  contents,
  agents,
  agentId,
  ownerId,
}: {
  contents: string[];
  agents: Awaited<ReturnType<typeof agentRosterRepository.listRoster>>;
  agentId: number;
  ownerId: number | null;
}): Promise<Record<number, ChatVerifiedActions>> {
  const tokens = contents.flatMap(collectChatDeepLinkTokens);
  if (!tokens.length) return {};
  const agent = agents.find((candidate) => candidate.id === agentId) ?? null;
  const sessions = await listChatSessions({ ownerId, agentId });
  const projectCodes = tokens.flatMap((token) => {
    const parsed = parseChatDeepLinkToken(token);
    return parsed?.kind === "project" ? [parsed.ref] : [];
  });
  const projects = agent ? await chatDeepLinkRepository.activeProjectsByCodes(projectCodes) : [];
  const result: Record<number, ChatVerifiedActions> = {};
  contents.forEach((content, index) => {
    result[index] = resolveChatDeepLinks({ content, projects, sessions, agent });
  });
  return result;
}

/**
 * Loads one conversation and the list the panel switches between. Asking for a key that has no
 * session row yet registers it — that is how the thread written before sessions existed becomes a
 * titled, resumable conversation instead of an orphan.
 */
export async function getStaffChat(req: Request) {
  const gate = await staffApiAccess();
  if (!gate.ok) return gate.response;
  const access = gate.access;
  const url = new URL(req.url);
  const agentId = Number(url.searchParams.get("agentId"));
  const sessionId = url.searchParams.get("sessionId") ?? "";
  if (!Number.isInteger(agentId)) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (sessionId && !isSessionKey(sessionId)) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  try {
    const ownerId = await getOwnerId();
    const principal = { ownerId, agentId };
    const session = sessionId
      ? await ensureChatSession(principal, { sessionId, agentId })
      : null;
    if (sessionId && !session) {
      return NextResponse.json({ error: "That conversation does not exist." }, { status: 404 });
    }
    const sessions = await listChatSessions(principal);
    const rows = sessionId
      ? await chatMessageRepository.listBySession(sessionId, agentId, 200)
      : [];
    const contents = rows.map((row) => row.content);
    const needsRoster = access.mode === "session" || contents.some((content) => collectChatDeepLinkTokens(content).length > 0);
    const agents = needsRoster ? await agentRosterRepository.listRoster() : [];
    const decisionContext = await chatDecisionContext({
      access, agents, ownerId, agentId, sessionOwnerId: session?.ownerId,
    });
    const verified = await verifiedActionsFor({ contents, agents, agentId, ownerId });
    const decisions = await resolveChatDecisions({
      contents,
      agentId,
      canDecide: decisionContext.canDecide,
    });
    return NextResponse.json({
      session,
      sessions,
      decisionContext,
      messages: rows.map((row, index) => toDTO(row, verified[index], decisions[index])),
    });
  } catch (err) {
    log.error("chat_history_failed", { error: err });
    return NextResponse.json({ error: "The conversation could not be loaded." }, { status: 500 });
  }
}

type PreparedStaffTurn = { ok: true; ctx: StaffTurnContext } | { ok: false; response: NextResponse };

async function prepareStaffTurn(input: {
  access: StaffAccess;
  agentId: number;
  ownerId: number | null;
  sessionId: string;
  message: string;
  visitorName: string;
  useToolsRequested: boolean;
  preferredToolRaw: string;
}): Promise<PreparedStaffTurn> {
  const readModel = await staffChatReadRepository.load(input.agentId);
  if (!readModel) {
    return { ok: false, response: NextResponse.json({ error: "That bot is no longer in the office." }, { status: 404 }) };
  }
  const begun = await beginStaffChatTurn(
    { principal: { ownerId: input.ownerId, agentId: input.agentId }, sessionId: input.sessionId, agentId: input.agentId, message: input.message },
    { sessions: { ensure: ensureChatSession } },
  );
  if (!begun.ok) {
    return {
      ok: false,
      response: NextResponse.json(
        begun.archived ? { error: begun.error, archived: true } : { error: begun.error },
        { status: begun.status },
      ),
    };
  }
  const session = begun.session;
  const decisionContext = await chatDecisionContext({
    access: input.access, agents: readModel.agents, ownerId: input.ownerId, agentId: input.agentId, sessionOwnerId: session.ownerId,
  });
  const history = await chatMessageRepository.listRecentHistory(input.sessionId, input.agentId, 12);
  const recentHistory = history.slice(-8);
  const agedTurns = history.slice(0, Math.max(0, history.length - 8)).map((h) => ({
    role: h.role === "assistant" ? ("assistant" as const) : ("user" as const),
    content: h.content,
  }));
  try {
    await refreshConversationMemory(input.sessionId, input.agentId, agedTurns);
  } catch (memoryError) {
    log.error("chat_memory_update_failed", { error: memoryError });
  }
  const memory = await getConversationMemory(input.sessionId, input.agentId);
  const masterPrompt = await getMasterPrompt();
  // The two editable layers, read fresh on every message so a cleared steer applies immediately.
  const steer = session.steer ?? "";
  const directive = await getBotDirective(input.agentId);
  // The shared context plus the rank documents this message mentions, on every model call (capped).
  const contextBlock = staffChatContextBlock(readModel.sharedNotes, readModel.contexts, readModel.agent.rank, input.message);
  return {
    ok: true,
    ctx: {
      readModel, session, decisionContext, memory, masterPrompt, steer, directive, contextBlock,
      recentHistory, message: input.message, visitorName: input.visitorName,
      useToolsRequested: input.useToolsRequested, preferredToolRaw: input.preferredToolRaw, access: input.access,
    },
  };
}

async function finalizeStaffTurn(input: {
  ctx: StaffTurnContext;
  draft: StaffTurnDraft;
  ownerId: number | null;
}): Promise<NextResponse> {
  const { ctx, draft } = input;
  const { sessionId, agentId } = ctx.session;
  const verifiedForReply = collectChatDeepLinkTokens(draft.reply).length
    ? (await verifiedActionsFor({ contents: [draft.reply], agents: ctx.readModel.agents, agentId, ownerId: input.ownerId }))[0] ?? {}
    : {};
  const decisionForReply = (
    await resolveChatDecisions({ contents: [draft.reply], agentId, canDecide: ctx.decisionContext.canDecide })
  )[0] ?? {};
  const saved = await chatMessageRepository.insertPair(
    { sessionId, agentId, role: "user", content: ctx.message, source: "user", sourceLabel: "" },
    { sessionId, agentId, role: "assistant", content: draft.reply, source: draft.source, sourceLabel: draft.sourceLabel },
  );
  // Bumps the session's last-activity stamp and titles an untitled conversation.
  const current = await ensureChatSession({ ownerId: input.ownerId, agentId }, { sessionId, agentId, firstMessage: ctx.message });
  const noToolsActive = hasNoToolsDirective(ctx.steer, ctx.directive, ctx.message);
  // Keep the tool picker available after a turn that offered tools but ran none; hide it
  // once a tool actually produced an outcome (including a queued approval).
  const showToolSuggestions = draft.source === "model" && !noToolsActive && draft.availableTools.length > 0 && draft.toolOutcomes.length === 0;
  return NextResponse.json({
    messages: saved.map((row) =>
      toDTO(row, row.role === "assistant" ? verifiedForReply : undefined, row.role === "assistant" ? decisionForReply : undefined),
    ),
    decisionContext: ctx.decisionContext,
    notice: draft.notice,
    session: current,
    // Names, statuses and request ids only. Arguments and results never leave the server.
    tools: draft.toolOutcomes.map((outcome) => ({
      name: outcome.name,
      status: outcome.status,
      ...(outcome.requestId ? { requestId: outcome.requestId } : {}),
      ...(outcome.error ? { error: outcome.error } : {}),
    })),
    toolSummary: describeToolOutcomes(draft.toolOutcomes),
    canUseTools: showToolSuggestions,
    availableTools: showToolSuggestions ? draft.availableTools : [],
    suggestedTools: showToolSuggestions ? draft.suggestedTools : [],
  });
}

export async function postStaffChat(req: Request) {
  const gate = await staffApiAccess();
  if (!gate.ok) return gate.response;
  const access = gate.access;
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(await readBoundedRequestText(req, 16_384)) as Record<string, unknown>;
  } catch (error) {
    return NextResponse.json({ error: error instanceof RequestBodyTooLarge ? "Request too large." : "Invalid request." }, { status: error instanceof RequestBodyTooLarge ? 413 : 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const agentId = Number(body.agentId);
  const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
  const message = typeof body.message === "string" ? body.message.trim() : "";
  const visitorName = typeof body.visitorName === "string" ? body.visitorName.trim().slice(0, 80) : "";
  const useToolsRequested = body.useTools === true;
  const preferredToolRaw = typeof body.preferredTool === "string" ? body.preferredTool.trim().slice(0, 40) : "";

  if (!Number.isInteger(agentId) || !isSessionKey(sessionId)) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (!message) return NextResponse.json({ error: "Type a question first." }, { status: 400 });
  if (message.length > 2000) {
    return NextResponse.json({ error: "That message is too long. Keep it under 2,000 characters." }, { status: 400 });
  }
  const ownerId = await getOwnerId();
  if (!(await allowed(rateLimitKey("staff-owner", String(ownerId ?? "demo"))))) {
    return NextResponse.json({ error: "You're sending messages very quickly. Wait a moment and try again." }, { status: 429 });
  }

  try {
    const prepared = await prepareStaffTurn({ access, agentId, ownerId, sessionId, message, visitorName, useToolsRequested, preferredToolRaw });
    if (!prepared.ok) return prepared.response;
    const draft = await generateStaffReply(prepared.ctx);
    return finalizeStaffTurn({ ctx: prepared.ctx, draft, ownerId });
  } catch (err) {
    log.error("chat_failed", { error: err });
    return NextResponse.json({ error: "The message could not be sent. Please try again." }, { status: 500 });
  }
}
