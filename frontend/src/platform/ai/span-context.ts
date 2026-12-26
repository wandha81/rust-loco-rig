import { AsyncLocalStorage } from "node:async_hooks";
import type { BaseCallbackHandler } from "@langchain/core/callbacks/base";

/**
 * Request-local store for a Design B trace-span session.
 *
 * The composition point enters the store around one agent invocation (carrying the
 * session), and `RimoraProviderChatModel` nests an attempt-scoped entry carrying the
 * LangChain run id around its provider call. `recordAiCall`'s post-insert correlation
 * observer runs inside that nested scope, which is how the real `call_id` is joined to
 * the observed run without synthesizing or inferring any identifier. The invoke sites
 * read `session.handler` to register the writer exactly once on the root runnable config.
 *
 * The store holds no module-level request data: the AsyncLocalStorage instance is a
 * stateless mechanism, and every value it carries is created per invocation.
 */

export interface AiTraceSpanStoreSession {
  /** The handler to register once on the root invocation `callbacks` config. */
  readonly handler: BaseCallbackHandler;
  /** Joins the real, post-insert `ai_calls.call_id` to the observed run. */
  noteCallInsert(runId: string | null | undefined, callId: string): void;
}

export interface AiTraceSpanStoreValue {
  /** The per-invocation session that owns pending span rows. */
  readonly session: AiTraceSpanStoreSession;
  /** Set only inside the provider-attempt scope; the LangChain run id of that attempt. */
  readonly attemptRunId?: string;
}

const storage = new AsyncLocalStorage<AiTraceSpanStoreValue>();

/** Runs `fn` with `value` visible to `getAiTraceSpanStore()` throughout its async context. */
export function runWithAiTraceSpanStore<T>(value: AiTraceSpanStoreValue, fn: () => T): T {
  return storage.run(value, fn);
}

/** The current invocation/attempt store, or undefined when tracing spans are off. */
export function getAiTraceSpanStore(): AiTraceSpanStoreValue | undefined {
  return storage.getStore();
}
