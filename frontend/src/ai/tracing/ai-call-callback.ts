import { createHash } from "node:crypto";
import { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import type { Serialized } from "@langchain/core/load/serializable";
import type { BaseMessage } from "@langchain/core/messages";
import type { LLMResult } from "@langchain/core/outputs";
import type { TraceSpanKind, TraceSpanRecord, TraceSpanStatus, RecordTraceSpan } from "./record-trace-span";
import { mergeSources, sanitizeAttrs, sanitizeName, statusForError } from "./ai-call-span-bounds";

/**
 * Design B callback writer: one bounded, append-only lifecycle row per observed
 * LangChain run, persisted through the narrow `RecordTraceSpan` port.
 *
 * Invariants (docs/change-requests/20261216T120544Z-cr-agent-trace-spans.md §3):
 * - Never throws into the observed operation; every callback body is best-effort.
 * - Allow-listed attributes only, bounded in key count, value length and serialized
 *   bytes (see `ai-call-span-bounds.ts`); message/prompt/tool-argument content never
 *   reaches the port (arguments at most as a bounded hash).
 * - `handleLLMNewToken` is ignored: token callbacks never touch the port.
 * - `call_id` is joined only from the real post-insert `ai_calls.call_id` delivered via
 *   `noteCallInsert`; an LLM span waits a bounded grace window for that join and is
 *   written with `callId: null` when no audit row exists. Never synthesized.
 * - Request-local state only: one session per invocation, released after completion.
 * - The observed operation's latency is untouched: writes are fire-and-forget and the
 *   port's failures are swallowed here.
 */

const DEFAULT_MAX_SPANS_PER_TRACE = 500;
const DEFAULT_GRACE_MS = 3_000;

export interface AiTraceSpanCorrelation {
  workflow?: string | null;
  runId?: string | null;
  agentTaskId?: string | null;
  delegationRunId?: string | null;
}

export interface AiTraceSpanSessionOptions {
  /** Insert-only persistence port; failures are swallowed by the session. */
  recordTraceSpan: RecordTraceSpan;
  /** Server-supplied correlation copied onto every span row (observational only). */
  correlation?: AiTraceSpanCorrelation;
  /** Link window after the root run ends; tests use a short value. */
  graceMs?: number;
  /** Bound on observed runs per trace (children per trace cap). */
  maxSpansPerTrace?: number;
}

export interface AiTraceSpanSession {
  /** The handler to pass once via the runnable/invocation `callbacks` config. */
  readonly handler: BaseCallbackHandler;
  /** Called by the post-insert audit correlation observer with the real call id. */
  noteCallInsert(runId: string | null | undefined, callId: string): void;
  /** Resolves once every observed run has been written (or the grace window elapsed). */
  readonly settled: Promise<void>;
  /** Releases request-local state; keeps an in-flight link window alive. */
  dispose(): void;
}

interface OpenSpan {
  kind: TraceSpanKind;
  name: string;
  startedAt: number;
  parentSpanId: string | null;
  attrs: Record<string, string | number | boolean>;
}

class InternalSession {
  readonly open = new Map<string, OpenSpan>();
  readonly pending = new Map<string, TraceSpanRecord>();
  readonly earlyCalls = new Map<string, string>();
  rootRunId: string | null = null;
  rootEnded = false;
  done = false;
  observed = 0;
  graceTimer: ReturnType<typeof setTimeout> | undefined;
  readonly graceMs: number;
  readonly maxSpans: number;
  readonly correlation: AiTraceSpanCorrelation;
  private readonly port: RecordTraceSpan;
  private resolveSettled!: () => void;
  readonly settled: Promise<void>;

  constructor(options: AiTraceSpanSessionOptions) {
    this.port = options.recordTraceSpan;
    this.graceMs = Math.max(0, options.graceMs ?? DEFAULT_GRACE_MS);
    this.maxSpans = Math.max(1, options.maxSpansPerTrace ?? DEFAULT_MAX_SPANS_PER_TRACE);
    this.correlation = options.correlation ?? {};
    this.settled = new Promise<void>((resolve) => { this.resolveSettled = resolve; });
  }

  /** Fire-and-forget, never throws. */
  write(span: TraceSpanRecord): void {
    try {
      void Promise.resolve(this.port(span)).catch(() => { /* best-effort persistence */ });
    } catch { /* the port must not take the operation down */ }
  }

  start(kind: TraceSpanKind, runId: string, parentRunId: string | null, name: string, startedAt: number, metadata: Record<string, unknown>): void {
    if (this.done || this.open.has(runId)) return;
    if (this.observed >= this.maxSpans) return;
    if (this.rootRunId === null && !parentRunId) this.rootRunId = runId;
    this.observed += 1;
    this.open.set(runId, {
      kind,
      name,
      startedAt,
      parentSpanId: parentRunId,
      attrs: sanitizeAttrs(metadata) ?? {},
    });
  }

  private buildRecord(open: OpenSpan, runId: string, status: TraceSpanStatus, now: number, extra?: Record<string, unknown>): TraceSpanRecord {
    const attrs = sanitizeAttrs({ ...open.attrs, ...(extra ?? {}) });
    return {
      spanId: runId,
      traceId: this.rootRunId ?? open.parentSpanId ?? runId,
      parentSpanId: open.parentSpanId,
      kind: open.kind,
      name: open.name,
      startedAt: open.startedAt,
      durationMs: Math.max(0, now - open.startedAt),
      status,
      attrs,
      callId: null,
      workflow: this.correlation.workflow ?? null,
      runId: this.correlation.runId ?? null,
      agentTaskId: this.correlation.agentTaskId ?? null,
      delegationRunId: this.correlation.delegationRunId ?? null,
    };
  }

  private take(runId: string): OpenSpan | undefined {
    const open = this.open.get(runId);
    if (open) this.open.delete(runId);
    return open;
  }

  /** Chain/tool runs persist immediately; LLM runs enter the link window. */
  close(kind: "chain" | "tool", runId: string, status: TraceSpanStatus): void {
    if (this.done) return;
    const open = this.take(runId);
    if (!open || open.kind !== kind) return;
    this.write(this.buildRecord(open, runId, status, Date.now()));
    if (runId === this.rootRunId) this.rootEndedCheck();
  }

  closeLlm(runId: string, status: TraceSpanStatus, extra?: Record<string, unknown>): void {
    if (this.done) return;
    const open = this.take(runId);
    if (!open || open.kind !== "llm") return;
    const record = this.buildRecord(open, runId, status, Date.now(), extra);
    const early = this.earlyCalls.get(runId);
    if (early !== undefined) {
      this.earlyCalls.delete(runId);
      this.write({ ...record, callId: early });
    } else {
      this.pending.set(runId, record);
    }
    if (runId === this.rootRunId) this.rootEndedCheck();
  }

  noteCallInsert(runId: string | null | undefined, callId: string): void {
    if (this.done || !runId || typeof callId !== "string" || !callId) return;
    const waiting = this.pending.get(runId);
    if (waiting) {
      this.pending.delete(runId);
      this.write({ ...waiting, callId });
      this.maybeComplete();
      return;
    }
    // The audit insert can finish before the llmEnd callback; remember the real id.
    this.earlyCalls.set(runId, callId);
  }

  /** The root run finished: everything still pending now has its full link window. */
  rootEndedCheck(): void {
    this.rootEnded = true;
    this.maybeComplete();
  }

  private maybeComplete(): void {
    if (this.done || !this.rootEnded) return;
    if (this.pending.size > 0) {
      if (!this.graceTimer) {
        this.graceTimer = setTimeout(() => {
          this.graceTimer = undefined;
          this.flushPendingWithoutLink();
          this.complete();
        }, this.graceMs);
      }
      return;
    }
    this.complete();
  }

  private flushPendingWithoutLink(): void {
    for (const record of this.pending.values()) this.write(record);
    this.pending.clear();
    this.earlyCalls.clear();
  }

  /** Runs observed at start but never ended (missed end callback) close as cancelled. */
  private finishStraySpans(): void {
    const now = Date.now();
    for (const [runId, open] of this.open) this.write(this.buildRecord(open, runId, "cancelled", now));
    this.open.clear();
  }

  private complete(): void {
    if (this.done) return;
    this.done = true;
    if (this.graceTimer) clearTimeout(this.graceTimer);
    this.graceTimer = undefined;
    this.finishStraySpans();
    this.pending.clear();
    this.earlyCalls.clear();
    this.resolveSettled();
  }

  dispose(): void {
    if (this.done) return;
    if (this.rootEnded) {
      // Keep the link window alive: a slow audit insert may still arrive within grace.
      this.maybeComplete();
      return;
    }
    // The invocation ended without its root run: close everything without a link.
    this.flushPendingWithoutLink();
    this.complete();
  }
}

class AiCallSpanHandler extends BaseCallbackHandler {
  name = "RimoraAiCallSpanHandler";

  constructor(private readonly session: InternalSession) {
    super();
  }

  private guard(body: () => void): void {
    try {
      body();
    } catch {
      /* a tracing failure never reaches the observed operation */
    }
  }

  handleChainStart(
    chain: Serialized,
    _inputs: unknown,
    runId: string,
    parentRunId?: string,
    _tags?: string[],
    metadata?: Record<string, unknown>,
    _runType?: string,
    runName?: string,
  ): void {
    this.guard(() => this.session.start(
      "chain",
      runId,
      parentRunId ?? null,
      sanitizeName(runName ?? chain?.id?.[chain?.id?.length - 1], "chain"),
      Date.now(),
      mergeSources(metadata),
    ));
  }

  handleChainEnd(_outputs: unknown, runId: string): void {
    this.guard(() => this.session.close("chain", runId, "ok"));
  }

  handleChainError(err: unknown, runId: string): void {
    this.guard(() => this.session.close("chain", runId, statusForError(err)));
  }

  handleChatModelStart(
    _llm: Serialized,
    _messages: BaseMessage[][],
    runId: string,
    parentRunId?: string,
    extraParams?: Record<string, unknown>,
    _tags?: string[],
    metadata?: Record<string, unknown>,
    runName?: string,
  ): void {
    this.guard(() => this.session.start(
      "llm",
      runId,
      parentRunId ?? null,
      sanitizeName(runName ?? extraParams?.ls_model_name, "model"),
      Date.now(),
      mergeSources(metadata, extraParams),
    ));
  }

  handleLLMStart(
    _llm: Serialized,
    _prompts: string[],
    runId: string,
    parentRunId?: string,
    extraParams?: Record<string, unknown>,
    _tags?: string[],
    metadata?: Record<string, unknown>,
    runName?: string,
  ): void {
    this.guard(() => this.session.start(
      "llm",
      runId,
      parentRunId ?? null,
      sanitizeName(runName ?? extraParams?.ls_model_name, "model"),
      Date.now(),
      mergeSources(metadata, extraParams),
    ));
  }

  handleLLMEnd(output: LLMResult, runId: string): void {
    this.guard(() => {
      const llmOutput = output && typeof output === "object"
        ? (output as LLMResult & { llmOutput?: Record<string, unknown> }).llmOutput
        : undefined;
      const extra: Record<string, unknown> = {};
      if (llmOutput && typeof llmOutput === "object") {
        if (typeof llmOutput.provider === "string") extra.provider = llmOutput.provider;
        if (typeof llmOutput.modelId === "string") extra.model_id = llmOutput.modelId;
      }
      this.session.closeLlm(runId, "ok", extra);
    });
  }

  handleLLMError(err: unknown, runId: string): void {
    this.guard(() => this.session.closeLlm(runId, statusForError(err)));
  }

  /** Token streaming must never touch the port. */
  handleLLMNewToken(): void {
    /* ignored by design */
  }

  handleToolStart(
    tool: Serialized,
    input: string,
    runId: string,
    parentRunId?: string,
    _tags?: string[],
    metadata?: Record<string, unknown>,
    runName?: string,
  ): void {
    this.guard(() => {
      const serialized = tool as Serialized & { name?: string };
      const name = sanitizeName(runName ?? serialized.name ?? serialized.id?.[serialized.id?.length - 1], "tool");
      // At most a bounded hash of the arguments: raw input never reaches the port.
      const argumentHash = createHash("sha256").update(String(input ?? "")).digest("hex").slice(0, 16);
      this.session.start("tool", runId, parentRunId ?? null, name, Date.now(), {
        ...mergeSources(metadata),
        tool_name: name,
        argument_hash: argumentHash,
      });
    });
  }

  handleToolEnd(_output: unknown, runId: string): void {
    this.guard(() => this.session.close("tool", runId, "ok"));
  }

  handleToolError(err: unknown, runId: string): void {
    this.guard(() => this.session.close("tool", runId, statusForError(err)));
  }
}

/**
 * Creates one request-local trace-span session. The composition point passes
 * `session.handler` exactly once through the runnable/invocation `callbacks` config
 * and wraps the invocation in the ALS store so the audit correlation observer can join
 * the real `call_id` (see `span-context.ts`).
 */
export function createAiTraceSpanSession(options: AiTraceSpanSessionOptions): AiTraceSpanSession {
  const session = new InternalSession(options);
  const handler = new AiCallSpanHandler(session);
  return {
    handler,
    noteCallInsert: (runId, callId) => {
      try {
        session.noteCallInsert(runId, callId);
      } catch {
        /* best-effort */
      }
    },
    settled: session.settled,
    dispose: () => {
      try {
        session.dispose();
      } catch {
        /* best-effort */
      }
    },
  };
}
