import "server-only";
import type { NormalizedToolCall } from "@/platform/ai/tool-wire";
import { redactMemory } from "@/shared/redaction";

/** Fixed limits for the first foreground CTO report-review slice. */
export const MAX_DEEPAGENT_SPECIALISTS = 3;
export const MAX_DEEPAGENT_TASK_CALLS_PER_RUN = 3;
export const MAX_DEEPAGENT_TASK_BYTES = 8_192;
export const MAX_DEEPAGENT_TASKS_PER_MODEL_RESPONSE = 3;
export const MAX_DEEPAGENT_COORDINATOR_MODEL_CALLS = 4;
export const MAX_DEEPAGENT_CHILD_MODEL_CALLS = 3;
export const MAX_DEEPAGENT_RUN_MODEL_CALLS = MAX_DEEPAGENT_COORDINATOR_MODEL_CALLS + MAX_DEEPAGENT_SPECIALISTS * MAX_DEEPAGENT_CHILD_MODEL_CALLS;
export const MAX_DEEPAGENT_RECURSION_STEPS = 12;
export const MAX_DEEPAGENT_RUN_WALLCLOCK_MS = 180_000;

export type ValidatedDeepAgentTask = {
  callId: string;
  childType: string;
  description: string;
};

export type DeepAgentTaskValidation =
  | { ok: true; task: ValidatedDeepAgentTask }
  | { ok: false; code: "invalid" | "unknown_child" | "oversized" | "duplicate" | "budget" };

const plainRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
  && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);

/** Validate one model-authored task before it reaches the DeepAgents task tool. */
export function validateDeepAgentTask(input: {
  callId: unknown;
  args: unknown;
  allowedChildTypes: ReadonlySet<string>;
}): DeepAgentTaskValidation {
  if (typeof input?.callId !== "string" || input.callId.length < 1 || input.callId.length > 120) {
    return { ok: false, code: "invalid" };
  }
  if (!plainRecord(input.args)) return { ok: false, code: "invalid" };
  const keys = Object.keys(input.args).sort();
  if (keys.length !== 2 || keys[0] !== "description" || keys[1] !== "subagent_type") {
    return { ok: false, code: "invalid" };
  }
  const childType = input.args.subagent_type;
  const rawDescription = input.args.description;
  if (typeof childType !== "string" || childType.length < 1 || childType.length > 64) {
    return { ok: false, code: "invalid" };
  }
  if (!input.allowedChildTypes.has(childType)) return { ok: false, code: "unknown_child" };
  if (typeof rawDescription !== "string" || rawDescription.includes("\0") || /[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(rawDescription)) {
    return { ok: false, code: "invalid" };
  }
  if (Buffer.byteLength(rawDescription, "utf8") > MAX_DEEPAGENT_TASK_BYTES) {
    return { ok: false, code: "oversized" };
  }
  const description = redactMemory(rawDescription).trim();
  if (!description || Buffer.byteLength(description, "utf8") > MAX_DEEPAGENT_TASK_BYTES) {
    return { ok: false, code: "invalid" };
  }
  return { ok: true, task: { callId: input.callId, childType, description } };
}

/**
 * Preflights an entire provider tool-call batch before any task is dispatched, then consumes
 * each exact call once at the graph-local task wrapper. This prevents a partially executed
 * parallel batch when one requested child/type/brief is invalid.
 */
export class DeepAgentTaskCallLedger {
  private readonly allowedChildTypes: ReadonlySet<string>;
  private readonly reservedByCallId = new Map<string, ValidatedDeepAgentTask>();
  private readonly usedCallIds = new Set<string>();
  private readonly reservedTypes = new Set<string>();
  private readonly usedTypes = new Set<string>();
  private readonly completedTypes = new Set<string>();

  constructor(allowedChildTypes: readonly string[]) {
    if (allowedChildTypes.length > MAX_DEEPAGENT_SPECIALISTS
      || new Set(allowedChildTypes).size !== allowedChildTypes.length
      || allowedChildTypes.some((value) => !/^[a-z][a-z0-9-]{0,63}$/.test(value))) {
      throw new TypeError("DeepAgent task allowlist is invalid.");
    }
    this.allowedChildTypes = new Set(allowedChildTypes);
  }

  reserveProviderBatch(calls: readonly NormalizedToolCall[]): void {
    if (calls.length > MAX_DEEPAGENT_TASKS_PER_MODEL_RESPONSE
      || this.usedTypes.size + this.reservedTypes.size + calls.length > MAX_DEEPAGENT_TASK_CALLS_PER_RUN) {
      throw new Error("The specialist task budget was exceeded.");
    }
    const pending: ValidatedDeepAgentTask[] = [];
    const newCallIds = new Set<string>();
    const newTypes = new Set<string>();
    for (const call of calls) {
      if (call.name !== "task") throw new Error("Only the DeepAgents task tool is allowed.");
      const validation = validateDeepAgentTask({
        callId: call.callId,
        args: call.arguments,
        allowedChildTypes: this.allowedChildTypes,
      });
      if (!validation.ok) throw new Error(`The specialist task was refused (${validation.code}).`);
      const task = validation.task;
      if (newCallIds.has(task.callId) || this.reservedByCallId.has(task.callId) || this.usedCallIds.has(task.callId)) {
        throw new Error("The specialist task call was refused (duplicate).");
      }
      if (newTypes.has(task.childType) || this.reservedTypes.has(task.childType) || this.usedTypes.has(task.childType)) {
        throw new Error("The specialist task call was refused (duplicate).");
      }
      newCallIds.add(task.callId);
      newTypes.add(task.childType);
      pending.push(task);
    }
    // No state is consumed until every member of the batch has passed validation.
    for (const task of pending) {
      this.reservedByCallId.set(task.callId, task);
      this.reservedTypes.add(task.childType);
    }
  }

  consumeToolCall(callId: unknown, args: unknown): ValidatedDeepAgentTask {
    const validation = validateDeepAgentTask({ callId, args, allowedChildTypes: this.allowedChildTypes });
    if (!validation.ok) throw new Error(`The specialist task was refused (${validation.code}).`);
    const reserved = this.reservedByCallId.get(validation.task.callId);
    if (!reserved
      || reserved.childType !== validation.task.childType
      || reserved.description !== validation.task.description) {
      throw new Error("The specialist task was not reserved by the current model response.");
    }
    this.reservedByCallId.delete(reserved.callId);
    this.usedCallIds.add(reserved.callId);
    this.reservedTypes.delete(reserved.childType);
    this.usedTypes.add(reserved.childType);
    return reserved;
  }

  markTaskCompleted(childType: string): void {
    if (!this.usedTypes.has(childType) || this.completedTypes.has(childType)) {
      throw new Error("The specialist task completion was not authorized.");
    }
    this.completedTypes.add(childType);
  }

  get completedTaskCount(): number {
    return this.completedTypes.size;
  }
}

/** Shared, per-run model budget for coordinator and specialists. */
export class DeepAgentModelCallBudget {
  private total = 0;
  private readonly callsByAgent = new Map<number, number>();
  private readonly limitsByAgent: ReadonlyMap<number, number>;

  constructor(input: { coordinatorAgentId: number; childAgentIds: readonly number[] }) {
    if (!Number.isSafeInteger(input.coordinatorAgentId) || input.coordinatorAgentId <= 0
      || input.childAgentIds.length > MAX_DEEPAGENT_SPECIALISTS
      || input.childAgentIds.some((id) => !Number.isSafeInteger(id) || id <= 0 || id === input.coordinatorAgentId)) {
      throw new TypeError("DeepAgent model-call budget identity is invalid.");
    }
    const limits = new Map<number, number>([[input.coordinatorAgentId, MAX_DEEPAGENT_COORDINATOR_MODEL_CALLS]]);
    for (const id of input.childAgentIds) {
      if (limits.has(id)) throw new TypeError("DeepAgent model-call budget contains duplicate identities.");
      limits.set(id, MAX_DEEPAGENT_CHILD_MODEL_CALLS);
    }
    this.limitsByAgent = limits;
  }

  consume(agentId: number): void {
    const perAgentLimit = this.limitsByAgent.get(agentId);
    if (perAgentLimit === undefined
      || this.total >= MAX_DEEPAGENT_RUN_MODEL_CALLS
      || (this.callsByAgent.get(agentId) ?? 0) >= perAgentLimit) {
      throw new Error("The DeepAgents model-call budget was exceeded.");
    }
    this.callsByAgent.set(agentId, (this.callsByAgent.get(agentId) ?? 0) + 1);
    this.total += 1;
  }
}
