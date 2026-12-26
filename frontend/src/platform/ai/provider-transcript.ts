import { AIMessage, HumanMessage, SystemMessage, ToolMessage, type BaseMessage } from "@langchain/core/messages";
import type { ChatTurn, ProviderTranscriptContent, ProviderTranscriptMessage } from "@/platform/ai/gateway";
import { formatAssistantToolTurn, formatToolResults, providerFamily, type NormalizedToolCall } from "@/platform/ai/tool-wire";

/** Narrow object guard shared by the transcript builder and the model bridge. */
export const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;

function messageText(message: BaseMessage): string {
  if (typeof message.content === "string") return message.content;
  if (!Array.isArray(message.content)) throw new Error("Unsupported provider message content.");
  const text: string[] = [];
  for (const block of message.content) {
    const record = asRecord(block);
    if (!record || record.type !== "text" || typeof record.text !== "string") {
      throw new Error("The DeepAgents report runtime accepts text messages only.");
    }
    text.push(record.text);
  }
  return text.join("");
}

/** Converts a LangChain message list into RIMORA's provider transcript shape. */
export function toProviderTranscript(messages: BaseMessage[], provider: string): {
  system: string;
  turns: ChatTurn[];
  extraMessages: ProviderTranscriptMessage[];
  extraContents: ProviderTranscriptContent[];
} {
  const family = providerFamily(provider);
  if (!family) throw new Error("The assigned provider is not supported by RIMORA's tool-call adapter.");

  const systems: string[] = [];
  const turns: ChatTurn[] = [];
  const extraMessages: ProviderTranscriptMessage[] = [];
  const extraContents: ProviderTranscriptContent[] = [];
  const outstandingToolCalls = new Set<string>();
  let toolExchangeSeen = false;

  for (const message of messages) {
    if (SystemMessage.isInstance(message) || message.type === "system") {
      systems.push(messageText(message));
      continue;
    }
    if (HumanMessage.isInstance(message) || message.type === "human") {
      if (toolExchangeSeen) throw new Error("A resumed DeepAgents turn contains an unsupported message order.");
      turns.push({ role: "user", content: messageText(message) });
      continue;
    }
    if (AIMessage.isInstance(message) || message.type === "ai") {
      const aiMessage = message as AIMessage;
      const text = messageText(message);
      const toolCalls = Array.isArray(aiMessage.tool_calls) ? aiMessage.tool_calls : [];
      if (!toolCalls.length) {
        if (toolExchangeSeen) throw new Error("A resumed DeepAgents turn contains an unsupported message order.");
        if (text.trim()) turns.push({ role: "assistant", content: text });
        continue;
      }
      toolExchangeSeen = true;
      const normalized: NormalizedToolCall[] = toolCalls.map((call) => {
        if (!call || typeof call.id !== "string" || !call.id || call.id.length > 120
          || typeof call.name !== "string" || !call.name || !asRecord(call.args)) {
          throw new Error("The DeepAgents tool-call transcript is invalid.");
        }
        if (outstandingToolCalls.has(call.id)) throw new Error("The DeepAgents tool-call transcript is duplicated.");
        outstandingToolCalls.add(call.id);
        return { callId: call.id, name: call.name, arguments: call.args };
      });
      const exchange = formatAssistantToolTurn(provider, text, normalized);
      extraMessages.push(...((exchange.messages ?? []) as unknown as ProviderTranscriptMessage[]));
      extraContents.push(...((exchange.contents ?? []) as unknown as ProviderTranscriptContent[]));
      continue;
    }
    if (ToolMessage.isInstance(message) || message.type === "tool") {
      const toolMessage = message as ToolMessage;
      if (!toolMessage.tool_call_id || !outstandingToolCalls.has(toolMessage.tool_call_id)) {
        throw new Error("The DeepAgents tool-result transcript is not paired with a task call.");
      }
      outstandingToolCalls.delete(toolMessage.tool_call_id);
      toolExchangeSeen = true;
      const exchange = formatToolResults(provider, [{
        callId: toolMessage.tool_call_id,
        name: toolMessage.name ?? "task",
        content: messageText(message),
        isError: toolMessage.status === "error",
      }]);
      extraMessages.push(...((exchange.messages ?? []) as unknown as ProviderTranscriptMessage[]));
      extraContents.push(...((exchange.contents ?? []) as unknown as ProviderTranscriptContent[]));
      continue;
    }
    throw new Error("The DeepAgents report runtime received an unsupported message type.");
  }

  if (outstandingToolCalls.size > 0 || !turns.some((turn) => turn.role === "user")) {
    throw new Error("The DeepAgents provider transcript is incomplete.");
  }
  return {
    system: systems.join("\n\n"),
    turns,
    extraMessages,
    extraContents,
  };
}
