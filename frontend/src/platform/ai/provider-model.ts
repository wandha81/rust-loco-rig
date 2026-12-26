import "server-only";
import {
  BaseChatModel,
  type BaseChatModelCallOptions,
  type BindToolsInput,
} from "@langchain/core/language_models/chat_models";
import { AIMessage, HumanMessage, SystemMessage, ToolMessage, type BaseMessage } from "@langchain/core/messages";
import type { ChatResult } from "@langchain/core/outputs";
import type { CallbackManagerForLLMRun } from "@langchain/core/callbacks/manager";
import { toJsonSchema, type JSONSchema } from "@langchain/core/utils/json_schema";
import type {
  CallProviderOptions,
  CallProviderTurnInput,
  CallProviderTurnResult,
  ChatTurn,
  ProviderModel,
  ProviderTranscriptContent,
  ProviderTranscriptMessage,
} from "@/platform/ai/gateway";
import {
  formatAssistantToolTurn,
  formatToolResults,
  providerFamily,
  type AdvertisedTool,
  type NormalizedToolCall,
} from "@/platform/ai/tool-wire";
import { getAiTraceSpanStore, runWithAiTraceSpanStore } from "@/platform/ai/span-context";
import { asRecord, toProviderTranscript } from "./provider-transcript";
import { MAX_DEEPAGENT_TASK_BYTES, DeepAgentModelCallBudget, DeepAgentTaskCallLedger } from "./report-guard";

export interface RimoraProviderChatModelConfig {
  /** Fully server-resolved model record. Never constructed from graph state or client input. */
  target: ProviderModel;
  actorId: number;
  actorName: string;
  sessionId: string;
  defaultUserAgent?: string;
  /** Explicitly injected inference tracer; never sourced from graph state. */
  tracing?: CallProviderOptions["tracing"];
  workflow: NonNullable<CallProviderOptions["workflow"]>;
  callBudget: DeepAgentModelCallBudget;
  /** Present only on the CTO coordinator; children are created with no tools. */
  taskLedger?: DeepAgentTaskCallLedger;
  /** Server-created task tool allowlist used for both provider schema and post-response checks. */
  allowedChildTypes?: readonly string[];
  /** Must reauthorize the principal/CTO or project-member child immediately before a provider call. */
  authorizeCall: () => Promise<boolean>;
  /** Product-bound provider turn call, injected by server composition so the telemetry seams
   *  (recorder, trace factory, context prep) bind at the composition point, never in platform. */
  callProviderTurn: (input: CallProviderTurnInput) => Promise<CallProviderTurnResult>;
  boundTools?: readonly AdvertisedTool[];
  correlation?: CallProviderOptions["correlation"];
  /** Closed, server-created allowlist for isolated read-only child tool adapters. */
  allowedToolNames?: readonly string[];
}

function deepAgentsTaskSchema(rawSchema: unknown): JSONSchema | null {
  // DeepAgents 1.17.1 bundles its own compact Zod object. Its task schema exposes the
  // reviewed `{ def: { type: "object", shape }, type: "object" }` form rather than the
  // `_zod` marker used by LangChain's converter, so validate that exact shape and build a
  // plain JSON Schema instead of forwarding implementation details to a provider.
  const root = asRecord(rawSchema);
  const def = root ? asRecord(root.def) : null;
  const shape = def ? asRecord(def.shape) : null;
  if (root?.type !== "object" || def?.type !== "object" || !shape) return null;
  const keys = Object.keys(shape).sort();
  if (keys.length !== 2 || keys[0] !== "description" || keys[1] !== "subagent_type") return null;
  for (const key of keys) {
    const property = asRecord(shape[key]);
    const propertyDef = property ? asRecord(property.def) : null;
    if (property?.type !== "string" || propertyDef?.type !== "string") return null;
  }
  return {
    type: "object",
    properties: {
      description: { type: "string" },
      subagent_type: { type: "string" },
    },
    required: keys,
    additionalProperties: false,
  } as JSONSchema;
}

function toolNameAndSchema(input: BindToolsInput): { name: string; description: string; schema: JSONSchema } {
  const record = asRecord(input);
  if (!record) throw new Error("The DeepAgents report runtime received an invalid tool definition.");
  const functionDef = asRecord(record.function);
  const name = typeof record.name === "string"
    ? record.name
    : typeof functionDef?.name === "string"
      ? functionDef.name
      : "";
  const description = typeof record.description === "string"
    ? record.description
    : typeof functionDef?.description === "string"
      ? functionDef.description
      : "";
  const rawSchema = record.schema ?? record.inputJsonSchema ?? functionDef?.parameters ?? record.parameters;
  if (!rawSchema) throw new Error("The DeepAgents report runtime received an invalid tool schema.");
  const rawSchemaRecord = asRecord(rawSchema);
  const deepAgentsSchema = deepAgentsTaskSchema(rawSchema);
  let schema: JSONSchema;
  if (deepAgentsSchema) schema = deepAgentsSchema;
  else if (rawSchemaRecord && ("properties" in rawSchemaRecord || "$schema" in rawSchemaRecord || "$ref" in rawSchemaRecord)) {
    schema = structuredClone(rawSchemaRecord) as JSONSchema;
  } else schema = toJsonSchema(rawSchema as Parameters<typeof toJsonSchema>[0]);
  return { name, description, schema };
}

function constrainedTaskSchema(schema: JSONSchema, allowedChildTypes: readonly string[]): JSONSchema {
  const root = asRecord(schema);
  const properties = root ? asRecord(root.properties) : null;
  const description = properties ? asRecord(properties.description) : null;
  const childType = properties ? asRecord(properties.subagent_type) : null;
  const propertyNames = properties ? Object.keys(properties).sort() : [];
  const rawRequired = root && Array.isArray(root.required) ? root.required : null;
  const validRequired = rawRequired !== null && rawRequired.every((value) => typeof value === "string");
  const required = validRequired ? [...rawRequired].sort() as string[] : [];
  if (root?.type !== "object"
    || propertyNames.length !== 2 || propertyNames[0] !== "description" || propertyNames[1] !== "subagent_type"
    || !validRequired || required.length !== 2 || required[0] !== "description" || required[1] !== "subagent_type"
    || description?.type !== "string" || childType?.type !== "string"
    || allowedChildTypes.length < 1 || allowedChildTypes.length > 3
    || new Set(allowedChildTypes).size !== allowedChildTypes.length) {
    throw new Error("The pinned DeepAgents task schema did not match its reviewed contract.");
  }
  // Rebuild a minimal provider-facing schema after validating the pinned task contract. Do not
  // forward unrecognized Zod metadata or package-specific schema extensions to the provider.
  return {
    type: "object",
    properties: {
      description: {
        type: "string",
        description: "The bounded task to execute with the selected specialist.",
        minLength: 1,
        maxLength: MAX_DEEPAGENT_TASK_BYTES,
      },
      subagent_type: {
        type: "string",
        description: "The server-approved specialist type.",
        minLength: 1,
        maxLength: 64,
        enum: [...allowedChildTypes],
      },
    },
    required: ["description", "subagent_type"],
    additionalProperties: false,
  } as JSONSchema;
}

function toAdvertisedTask(input: BindToolsInput, allowedChildTypes: readonly string[]): AdvertisedTool {
  const parsed = toolNameAndSchema(input);
  if (parsed.name !== "task" || !parsed.description.trim()) {
    throw new Error("Only the graph-local DeepAgents task tool is permitted.");
  }
  return {
    name: "task",
    description: parsed.description.slice(0, 200),
    inputJsonSchema: constrainedTaskSchema(parsed.schema, allowedChildTypes) as AdvertisedTool["inputJsonSchema"],
  };
}

function toAdvertisedChildReadTool(input: BindToolsInput, allowedToolNames: readonly string[]): AdvertisedTool {
  const parsed = toolNameAndSchema(input);
  if (!allowedToolNames.includes(parsed.name) || parsed.name === "task") {
    throw new Error("The child requested a tool outside its server read-only allowlist.");
  }
  return { name: parsed.name, description: parsed.description.slice(0, 200), inputJsonSchema: parsed.schema as AdvertisedTool["inputJsonSchema"] };
}

function requireTaskArgs(value: unknown): Record<string, unknown> {
  const record = asRecord(value);
  if (!record || typeof record.description !== "string" || typeof record.subagent_type !== "string") {
    throw new Error("The provider returned an invalid specialist task call.");
  }
  return record;
}

function createAssistantMessage(result: CallProviderTurnResult, config: RimoraProviderChatModelConfig): AIMessage {
  if (result.turn.calls.some((call) => !call.ok)) {
    throw new Error("The provider returned a malformed tool call.");
  }
  const calls = result.calls;
  if (calls.length > 0) {
    if (config.taskLedger) {
      const allowedChildTypes = config.allowedChildTypes ?? [];
      if (config.boundTools?.length !== 1 || config.boundTools[0]?.name !== "task") {
        throw new Error("The provider returned an unbound coordinator tool call.");
      }
      for (const call of calls) {
        if (call.name !== "task") throw new Error("Only the graph-local DeepAgents task tool is permitted.");
        requireTaskArgs(call.arguments);
      }
      config.taskLedger.reserveProviderBatch(calls);
      for (const call of calls) {
        const args = requireTaskArgs(call.arguments);
        if (!allowedChildTypes.includes(args.subagent_type as string)) {
          throw new Error("The provider requested a specialist outside the server allowlist.");
        }
      }
    } else {
      const allowed = new Set(config.allowedToolNames ?? []);
      const bound = new Set((config.boundTools ?? []).map((entry) => entry.name));
      if (!allowed.size || calls.some((call) => !allowed.has(call.name) || !bound.has(call.name) || !asRecord(call.arguments))) {
        throw new Error("The provider returned a tool outside the child read-only allowlist.");
      }
    }
  }

  return new AIMessage({
    content: result.text,
    tool_calls: calls.map((call) => ({
      id: call.callId,
      name: call.name,
      args: call.arguments as Record<string, unknown>,
      type: "tool_call" as const,
    })),
  });
}

/**
 * Narrow LangChain BaseChatModel adapter around RIMORA's existing provider/telemetry path.
 * It never resolves secrets itself and never accepts provider/model/key-slot fields from input
 * messages; all authority-bearing model details are constructor configuration from the server.
 */
export class RimoraProviderChatModel extends BaseChatModel<BaseChatModelCallOptions> {
  lc_serializable = false;
  private readonly config: RimoraProviderChatModelConfig;

  constructor(config: RimoraProviderChatModelConfig) {
    super({ disableStreaming: true });
    if (!config || !Number.isSafeInteger(config.actorId) || config.actorId <= 0
      || !config.sessionId || config.sessionId.length > 128
      || !config.target?.modelId || !config.target.provider
      || !providerFamily(config.target.provider)
      || typeof config.authorizeCall !== "function" || typeof config.callProviderTurn !== "function") {
      throw new TypeError("RimoraProviderChatModel requires a server-resolved provider model and actor.");
    }
    this.config = { ...config, boundTools: config.boundTools ?? [] };
  }

  _llmType(): string {
    return "rimora-call-provider-turn";
  }

  /** Coordinators bind the graph-local task tool; children may bind only their fixed read-only allowlist. */
  bindTools(tools: BindToolsInput[], _kwargs?: Partial<BaseChatModelCallOptions>): RimoraProviderChatModel {
    if (!Array.isArray(tools)) throw new Error("The DeepAgents report runtime received an invalid tool list.");
    if (tools.length === 0) return new RimoraProviderChatModel({ ...this.config, boundTools: [] });
    if (this.config.taskLedger) {
      if (tools.length !== 1) throw new Error("The coordinator may bind only the graph-local task tool.");
      const advertised = toAdvertisedTask(tools[0], this.config.allowedChildTypes ?? []);
      return new RimoraProviderChatModel({ ...this.config, boundTools: [advertised] });
    }
    const allowlist = this.config.allowedToolNames ?? [];
    if (!allowlist.length || tools.length > allowlist.length) throw new Error("The child tool list is outside its server allowlist.");
    const advertised = tools.map((entry) => toAdvertisedChildReadTool(entry, allowlist));
    if (new Set(advertised.map((entry) => entry.name)).size !== advertised.length) throw new Error("The child tool list contains duplicates.");
    return new RimoraProviderChatModel({ ...this.config, boundTools: advertised });
  }

  async _generate(
    messages: BaseMessage[],
    options: this["ParsedCallOptions"],
    runManager?: CallbackManagerForLLMRun,
  ): Promise<ChatResult> {
    // Design B attempt bridge: nest the provider call in an attempt-scoped ALS entry
    // carrying this run's LangChain run id, so recordAiCall's post-insert correlation
    // observer can join the real call_id to the observed span. Without a store (flag
    // off) the path is identical to the pre-wiring behavior.
    const store = getAiTraceSpanStore();
    if (!store) return this.runProviderTurn(messages, options);
    return runWithAiTraceSpanStore(
      { ...store, attemptRunId: runManager?.runId },
      () => this.runProviderTurn(messages, options),
    );
  }

  private async runProviderTurn(
    messages: BaseMessage[],
    options: this["ParsedCallOptions"],
  ): Promise<ChatResult> {
    if (!(await this.config.authorizeCall())) {
      throw new Error("The DeepAgents report call was no longer authorized.");
    }
    this.config.callBudget.consume(this.config.actorId);
    const transcript = toProviderTranscript(messages, this.config.target.provider);
    const result = await this.config.callProviderTurn({
      target: this.config.target,
      modelId: this.config.target.modelId,
      system: transcript.system,
      turns: transcript.turns,
      sessionId: this.config.sessionId,
      tools: [...(this.config.boundTools ?? [])],
      allowDeepAgentsTask: this.config.taskLedger !== undefined
        && (this.config.boundTools ?? []).some((tool) => tool.name === "task"),
      extraMessages: transcript.extraMessages,
      extraContents: transcript.extraContents,
      signal: options.signal,
      options: {
        workflow: this.config.workflow,
        tracing: this.config.tracing,
        actorId: this.config.actorId,
        actorName: this.config.actorName,
        defaultUserAgent: this.config.defaultUserAgent,
        correlation: this.config.correlation ?? { runId: this.config.sessionId },
        promptComponents: {
          systemChars: transcript.system.length,
          contextChars: 0,
          userTurnChars: transcript.turns.reduce((total, turn) => total + turn.content.length, 0),
          totalChars: transcript.system.length + transcript.turns.reduce((total, turn) => total + turn.content.length, 0),
        },
      },
    });
    const message = createAssistantMessage(result, this.config);
    return {
      generations: [{ text: message.text, message }],
      llmOutput: { provider: this.config.target.provider, modelId: this.config.target.modelId },
    };
  }
}
