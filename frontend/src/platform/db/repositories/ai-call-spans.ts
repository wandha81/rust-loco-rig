import { asc, eq } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { aiCallSpans } from "@/platform/db/schema/index";

/**
 * Insert-only repository for `ai_call_spans` (Design B trace spans).
 *
 * This is the concrete, structural implementation of the `RecordTraceSpan` port declared
 * in `src/ai/tracing/record-trace-span.ts`. It deliberately does not import the AI layer
 * (platform infrastructure must not depend upward); the composition points assign this
 * function to the port type, which is where TypeScript verifies the contract.
 *
 * Append-only by construction: the module exposes exactly one writer and contains no
 * UPDATE or DELETE path. The contract guard in `tests/contract/contract-schema.test.mjs`
 * fails if one ever appears.
 */
export async function recordTraceSpan(span: {
  spanId: string;
  traceId: string;
  parentSpanId: string | null;
  kind: "chain" | "llm" | "tool";
  name: string;
  startedAt: number;
  durationMs: number;
  status: "ok" | "error" | "cancelled";
  attrs: Record<string, string | number | boolean> | null;
  callId: string | null;
  workflow: string | null;
  runId: string | null;
  agentTaskId: string | null;
  delegationRunId: string | null;
}): Promise<void> {
  await db.insert(aiCallSpans).values({
    spanId: span.spanId,
    traceId: span.traceId,
    parentSpanId: span.parentSpanId,
    kind: span.kind,
    name: span.name,
    startedAt: span.startedAt,
    durationMs: span.durationMs,
    status: span.status,
    attrsJson: span.attrs,
    callId: span.callId,
    workflow: span.workflow,
    runId: span.runId,
    agentTaskId: span.agentTaskId,
    delegationRunId: span.delegationRunId,
  });
}

/**
 * Console read path for the waterfall: the bounded span tree of the trace that
 * produced `callId` (empty when spans are off or the call has none). Reads never
 * mutate; the module still exposes no UPDATE or DELETE path.
 */
export async function getCallTraceSpans(callId: string, limit = 300): Promise<typeof aiCallSpans.$inferSelect[]> {
  const id = (callId ?? "").trim();
  if (!id) return [];
  const [anchor] = await db.select().from(aiCallSpans).where(eq(aiCallSpans.callId, id)).limit(1);
  if (!anchor) return [];
  return db
    .select()
    .from(aiCallSpans)
    .where(eq(aiCallSpans.traceId, anchor.traceId))
    .orderBy(asc(aiCallSpans.startedAt), asc(aiCallSpans.spanId))
    .limit(limit);
}

/** Resolves a console `traceId` filter to the server run id the trace's spans carry. */
export async function findTraceRunId(traceId: string): Promise<string | null> {
  const id = (traceId ?? "").trim();
  if (!id) return null;
  const rows = await db
    .select({ runId: aiCallSpans.runId })
    .from(aiCallSpans)
    .where(eq(aiCallSpans.traceId, id))
    .limit(10);
  return rows.find((row) => row.runId !== null)?.runId ?? null;
}
