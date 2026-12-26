"use server";

import { z } from "zod";
import { staffAccess } from "@/features/identity";
import { DEMO_MODE_DESTRUCTIVE_REFUSAL } from "@/platform/auth/session-rules";
import type { ChatToolGateConfig } from "../infrastructure/chat-tool-gates";
import { demoRefusal } from "@/platform/actions/access";
import { defineAction } from "@/platform/actions/define-action";
import type { ActionResult } from "@/shared/result";
import { CHAT_TOOL_GATE_OWNER_REFUSAL, saveChatToolGates as saveGates } from "../application/chat-tool-gates";
import { archiveFeedback } from "../application/chat-feedback";
import { archiveConversation as archive, renameConversation as rename, steerConversation } from "../application/conversations";
import { chatFeedbackDeps, chatToolGateDeps, conversationDeps, staffChatPrincipal } from "./deps";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.chat.server.actions");
const chatInvalid = "That conversation is no longer in the office.";

// The published surfaces never narrowed these inputs; the helpers own the rules.
const steerInput = z.transform((raw: { sessionId: string; steer: string }) => raw);
const renameInput = z.transform((raw: { sessionId: string; title: string }) => raw);
const archiveInput = z.transform((raw: { sessionId: string; archived: boolean }) => raw);
const gateInput = z.transform((raw: ChatToolGateConfig) => raw);
const noInput = z.transform(() => ({}));

const steerAction = defineAction({
  access: staffAccess,
  input: steerInput,
  invalid: chatInvalid,
  run: async (input: { sessionId: string; steer: string }) => steerConversation(await staffChatPrincipal(), input.sessionId, input.steer, conversationDeps),
  revalidate: [["/"], ["/chats"]],
  unexpected(error) {
    log.error("saveconversationsteer_failed", { error: error });
    return { ok: false, error: "The steer could not be saved. Please try again." };
  },
});

const renameAction = defineAction({
  access: staffAccess,
  input: renameInput,
  invalid: chatInvalid,
  run: async (input: { sessionId: string; title: string }) => rename(await staffChatPrincipal(), input.sessionId, input.title, conversationDeps),
  revalidate: [["/"], ["/chats"]],
  unexpected(error) {
    log.error("renameconversation_failed", { error: error });
    return { ok: false, error: "The name could not be saved. Please try again." };
  },
});

const archiveAction = defineAction({
  access: staffAccess,
  input: archiveInput,
  invalid: chatInvalid,
  run: async (input: { sessionId: string; archived: boolean }) => archive(await staffChatPrincipal(), input.sessionId, input.archived, conversationDeps),
  revalidate: [["/"], ["/chats"]],
  unexpected(error) {
    log.error("archiveconversation_failed", { error: error });
    return { ok: false, error: "The conversation could not be archived. Please try again." };
  },
});

const saveGatesAction = defineAction({
  access: staffAccess,
  input: gateInput,
  invalid: CHAT_TOOL_GATE_OWNER_REFUSAL,
  run: (input: ChatToolGateConfig, access: { mode: string }) => saveGates(input, access.mode === "demo", chatToolGateDeps),
  revalidate: [["/chat-tool-gates"], ["/chats"]],
  unexpected(error) {
    log.error("savechattoolgates_failed", { error: error });
    return { ok: false, error: "The chat tool gate settings could not be saved. Please try again." };
  },
});

const archiveFeedbackAction = defineAction({
  access: demoRefusal(staffAccess, DEMO_MODE_DESTRUCTIVE_REFUSAL),
  input: noInput,
  invalid: "The chat feedback archive failed. Nothing was hidden. Please try again.",
  run: () => archiveFeedback(chatFeedbackDeps),
  revalidate: [["/chats"]],
  unexpected(error) {
    log.error("archivechatfeedback_failed", { error: error });
    return { ok: false, error: "The chat feedback archive failed. Nothing was hidden. Please try again." };
  },
});

/** "How this conversation should go". An empty string clears it, which applies to the next reply. */
export async function saveConversationSteer(sessionId: string, steer: string): Promise<ActionResult<{ steer: string }>> {
  return steerAction({ sessionId, steer });
}

export async function renameConversation(sessionId: string, title: string): Promise<ActionResult<{ title: string }>> {
  return renameAction({ sessionId, title });
}

/** Archive (or restore) a conversation. Messages are never deleted by this path. */
export async function archiveConversation(sessionId: string, archived: boolean): Promise<ActionResult<{ archived: boolean }>> {
  return archiveAction({ sessionId, archived });
}

/**
 * Configures which ranks may use which registered tools in chat with the same challenge-token
 * guardrails as operator-direct chat. The owner-CEO always retains direct access; this config is
 * additive, and outside demo mode only the owner-CEO may change it.
 */
export async function saveChatToolGates(input: ChatToolGateConfig): Promise<ActionResult<ChatToolGateConfig>> {
  return saveGatesAction(input);
}

/** Hide chat feedback older than the fixed window. Nothing is deleted or written to any other trail. */
export async function archiveChatFeedback(): Promise<ActionResult<{ hidden: number }>> {
  return archiveFeedbackAction(undefined);
}
