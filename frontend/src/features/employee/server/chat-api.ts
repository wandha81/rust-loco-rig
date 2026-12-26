/**
 * Employee chat HTTP composition, moved verbatim from `app/api/employee/chat/route.ts`
 * (WP1) so the route stays a thin delivery adapter. The employee session repository
 * stays employee-owned: it binds a conversation key to this employee account and
 * refuses staff or other-employee threads before any history or model work.
 */
import { loadSkillPlaybookPointers } from "@/features/delivery/server/harness-actions";
import { NextResponse } from "next/server";
import { chatMessageRepository, type ChatMessageRow } from "@/features/chat/server/store-actions";
import { employeeChatSessionRepository } from "../infrastructure/chat-sessions";
import { callProvider, type ChatTurn } from "@/ai/model/gateway";
import { recordNoKeyAiCall } from "@/features/telemetry";
import { safeErrorCategory } from "@/features/telemetry";
import { resolveKey } from "@/platform/ai/request-shaping";
import { buildEmployeeChatSystemPrompt, employeeChatContextBlock, localEmployeeChatAnswer } from "../application/chat-prompt";;
import { employeeChatReadRepository } from "../infrastructure/chat-read-model";
import { getConversationMemory, getMasterPrompt, refreshConversationMemory } from "@/features/chat/server/store-actions";
import { getBotDirective } from "@/features/agents";
import { getEmployeeSession, EMPLOYEE_CHAT_SESSION_PATTERN } from "@/features/employee";
import { isEmployeeViewEnabled } from "@/features/employee";
import { rateLimitKey, takeRateLimitSlot } from "@/features/identity";
import { readBoundedRequestText, RequestBodyTooLarge } from "@/platform/http/request-body";
import type { ChatMessageDTO } from "@/features/chat";

import { createLogger } from "@/platform/logging/logger";
import { envSnapshot } from "@/platform/config/env";
import { skillsDisclosureEnabled } from "@/features/knowledge";

const log = createLogger("features.employee.server.chat-api");
const MAX_MESSAGE = 2000;
const MAX_BODY_BYTES = 16_384;

async function allowed(identity: string): Promise<boolean> {
  try {
    return (await takeRateLimitSlot({ scope: "employee-chat", identity, limit: 20 })).allowed;
  } catch {
    return false;
  }
}

/** Employees never see typed markers — their panel renders plain text only. */
const stripMarkers = (value: string) => value.replace(/\[\[[^\]\n]{0,200}\]\]/g, "").replace(/\n{3,}/g, "\n\n").trim();

function toDTO(row: ChatMessageRow): ChatMessageDTO {
  return {
    id: row.id,
    role: row.role === "assistant" ? "assistant" : "user",
    content: row.content,
    source: row.source === "model" ? "model" : row.source === "local" ? "local" : "user",
    sourceLabel: row.sourceLabel,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Registers the browser's conversation key the first time it is used, bound to this employee.
 * Returns null when the key already exists but belongs to a different principal.
 */
function ensureEmployeeChatSession(input: {
  sessionId: string;
  agentId: number;
  accountId: number;
  firstMessage?: string;
}) {
  return employeeChatSessionRepository.ensureSession(input);
}

export async function getEmployeeChat(req: Request) {
  if (!isEmployeeViewEnabled()) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }
  const session = await getEmployeeSession();
  if (!session) return NextResponse.json({ error: "Sign in to the employee view." }, { status: 401 });

  const url = new URL(req.url);
  const sessionId = url.searchParams.get("sessionId") ?? "";
  if (!EMPLOYEE_CHAT_SESSION_PATTERN.test(sessionId)) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  try {
    const row = await ensureEmployeeChatSession({ sessionId, agentId: session.bot.id, accountId: session.accountId });
    if (!row) return NextResponse.json({ error: "That conversation does not exist." }, { status: 404 });
    const messages = await chatMessageRepository.listBySession(sessionId, session.bot.id, 200);
    return NextResponse.json({ messages: messages.map(toDTO) });
  } catch (err) {
    log.error("employee_chat_history_failed", { error: err });
    return NextResponse.json({ error: "The conversation could not be loaded." }, { status: 500 });
  }
}

type EmployeeChatContext = NonNullable<Awaited<ReturnType<typeof employeeChatReadRepository.load>>>;
type EmployeeSession = NonNullable<Awaited<ReturnType<typeof getEmployeeSession>>>;

interface PreparedEmployeeTurn {
  chatContext: EmployeeChatContext;
  prompt: string;
  promptComponents: {
    systemChars: number;
    contextChars: number;
    historyChars: number;
    userTurnChars: number;
    totalChars: number;
  };
  recentHistory: Awaited<ReturnType<typeof chatMessageRepository.listRecentHistory>>;
  openTasks: Awaited<ReturnType<typeof employeeChatReadRepository.listOpenTasks>>;
}

type PrepareOutcome = { ok: true; prepared: PreparedEmployeeTurn } | { ok: false; response: NextResponse };

async function prepareEmployeeTurn(input: {
  session: EmployeeSession;
  sessionId: string;
  message: string;
}): Promise<PrepareOutcome> {
  const { sessionId, message } = input;
  const chatContext = await employeeChatReadRepository.load(input.session.bot.id);
  if (!chatContext) {
    return { ok: false, response: NextResponse.json({ error: "Your assistant is no longer in the office." }, { status: 404 }) };
  }
  const { agent } = chatContext;
  const conversation = await ensureEmployeeChatSession({ sessionId, agentId: agent.id, accountId: input.session.accountId, firstMessage: message });
  if (!conversation) {
    return { ok: false, response: NextResponse.json({ error: "That conversation does not exist." }, { status: 404 }) };
  }

  // Read-only facts about the pair's shared open work, labelled so the model treats them as context.
  const openTasks = await employeeChatReadRepository.listOpenTasks(agent.id);
  const tasksBlock = openTasks.length
    ? [
        "",
        "READ-ONLY FACT — open tasks assigned to you (this assistant), which the employee may ask about. You cannot change them; if asked to update one, say a workspace operator or manager must do it:",
        ...openTasks.map((task) => `- [${task.projectCode}] ${task.title} — ${task.status}, ${task.points} story points`),
      ].join("\n")
    : "";

  const history = await chatMessageRepository.listRecentHistory(sessionId, agent.id, 12);
  const recentHistory = history.slice(-8);
  const agedTurns = history.slice(0, Math.max(0, history.length - 8)).map((h) => ({
    role: h.role === "assistant" ? ("assistant" as const) : ("user" as const),
    content: h.content,
  }));
  try {
    await refreshConversationMemory(sessionId, agent.id, agedTurns);
  } catch (memoryError) {
    log.error("employee_chat_memory_update_failed", { error: memoryError });
  }
  const memory = await getConversationMemory(sessionId, agent.id);
  const masterPrompt = await getMasterPrompt();
  // The bot's owner-set directive still shapes its behaviour; employee identity never widens scope.
  const directive = await getBotDirective(agent.id);
  const contextBlock = employeeChatContextBlock(chatContext.sharedNotes, chatContext.contexts, agent.rank, message);

  const prompt = buildEmployeeChatSystemPrompt({
    discloseSkills: skillsDisclosureEnabled(envSnapshot()),
    agent,
    skills: chatContext.skills,
    contexts: chatContext.contexts,
    sharedNotes: chatContext.sharedNotes,
    memory,
    masterPrompt,
    directive,
    question: message,
    playbooks: await loadSkillPlaybookPointers(agent.id, agent.rank),
  }) + tasksBlock;
  const promptComponents = {
    systemChars: prompt.length,
    contextChars: contextBlock.length,
    historyChars: recentHistory.reduce((sum, h) => sum + h.content.length, 0),
    userTurnChars: message.length,
    totalChars: prompt.length + recentHistory.reduce((sum, h) => sum + h.content.length, message.length),
  };
  return { ok: true, prepared: { chatContext, prompt, promptComponents, recentHistory, openTasks } };
}

interface EmployeeReplyDraft {
  reply: string;
  source: "model" | "local";
  sourceLabel: string;
  notice: string | null;
}

async function generateEmployeeReply(input: {
  prepared: PreparedEmployeeTurn;
  sessionId: string;
  message: string;
}): Promise<EmployeeReplyDraft> {
  const { agent, model } = input.prepared.chatContext;
  const message = input.message;
  const sessionId = input.sessionId;
  let reply = "";
  let source: "model" | "local" = "local";
  let sourceLabel = "Local assistant";
  let notice: string | null = null;
  const prompt = input.prepared.prompt;
  const promptComponents = input.prepared.promptComponents;

  if (model && resolveKey(model)) {
    const turns: ChatTurn[] = [
      ...input.prepared.recentHistory.map((h) => ({ role: h.role === "assistant" ? ("assistant" as const) : ("user" as const), content: h.content })),
      { role: "user", content: message },
    ];
    try {
      reply = await callProvider(model, model.modelId, prompt, turns, sessionId, {
        workflow: "employee_chat",
        actorId: agent.id,
        actorName: agent.name,
        promptComponents,
      });
      source = "model";
      sourceLabel = model.label;
    } catch (err) {
      log.error("employee_chat_provider_call_failed", { detail: `employee chat provider call failed (${model.provider}/${model.modelId}: ${safeErrorCategory(err)})` });
      notice = `${model.label} did not respond, so the local assistant answered from the workspace records.`;
    }
  } else if (model) {
    notice = `No API key is configured for your assistant's model, so the local assistant answered from the workspace records.`;
    void recordNoKeyAiCall({
      provider: model.provider,
      modelId: model.modelId,
      workflow: "employee_chat",
      actorId: agent.id,
      actorName: agent.name,
      promptComponents: { contextChars: promptComponents.contextChars, userTurnChars: promptComponents.userTurnChars },
    });
  } else {
    notice = "No model is assigned to your assistant, so the local assistant answered from the workspace records.";
  }

  if (source === "local") {
    reply = localEmployeeChatAnswer(message, agent, input.prepared.chatContext.skills, input.prepared.openTasks);
  }
  reply = stripMarkers(reply);
  if (!reply) reply = "I don't know yet — ask me about your projects, tasks, meetings or the office.";
  return { reply, source, sourceLabel, notice };
}

export async function postEmployeeChat(req: Request) {
  if (!isEmployeeViewEnabled()) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }
  const session = await getEmployeeSession();
  if (!session) return NextResponse.json({ error: "Sign in to the employee view." }, { status: 401 });
  if (session.mustChangePassword) {
    return NextResponse.json({ error: "Set your permanent password first." }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(await readBoundedRequestText(req, MAX_BODY_BYTES) || "{}") as Record<string, unknown>;
  } catch (error) {
    return NextResponse.json({ error: error instanceof RequestBodyTooLarge ? "That request body is too large." : "Invalid request." }, { status: error instanceof RequestBodyTooLarge ? 413 : 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!EMPLOYEE_CHAT_SESSION_PATTERN.test(sessionId)) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (!message) return NextResponse.json({ error: "Type a question first." }, { status: 400 });
  if (message.length > MAX_MESSAGE) {
    return NextResponse.json({ error: `That message is too long. Keep it under ${MAX_MESSAGE.toLocaleString()} characters.` }, { status: 400 });
  }
  if (!(await allowed(rateLimitKey("employee-account", String(session.accountId))))) {
    return NextResponse.json({ error: "You're sending messages very quickly. Wait a moment and try again." }, { status: 429 });
  }

  try {
    const outcome = await prepareEmployeeTurn({ session, sessionId, message });
    if (!outcome.ok) return outcome.response;
    const { agent } = outcome.prepared.chatContext;
    const draft = await generateEmployeeReply({ prepared: outcome.prepared, sessionId, message });
    const saved = await chatMessageRepository.insertPair(
      { sessionId, agentId: agent.id, role: "user", content: message, source: "user", sourceLabel: "" },
      { sessionId, agentId: agent.id, role: "assistant", content: draft.reply, source: draft.source, sourceLabel: draft.sourceLabel },
    );
    const current = await ensureEmployeeChatSession({ sessionId, agentId: agent.id, accountId: session.accountId, firstMessage: message });
    return NextResponse.json({ messages: saved.map(toDTO), notice: draft.notice, session: current ? { sessionId: current.sessionId, title: current.title } : null });
  } catch (err) {
    log.error("employee_chat_failed", { error: err });
    return NextResponse.json({ error: "The message could not be sent. Please try again." }, { status: 500 });
  }
}
