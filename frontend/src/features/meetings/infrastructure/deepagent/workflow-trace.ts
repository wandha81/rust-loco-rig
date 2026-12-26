import { ROOT_CONTEXT, SpanKind, SpanStatusCode, isSpanContextValid, trace, type Context, type Span, type SpanContext, type Tracer } from "@opentelemetry/api";

/** Test/integration seam: link is observational only, never an owner or checkpoint binding. */
export interface MeetingWorkflowTracing {
  tracer: Tracer;
  parent?: Context;
  previous?: SpanContext;
}

export async function withMeetingWorkflowSpan<T>(tracing: MeetingWorkflowTracing | undefined, phase: "run" | "resume", run: () => Promise<T>): Promise<T> {
  let span: Span | undefined;
  if (tracing) {
    try {
      const previous = tracing.previous;
      // Deliberately discard tracestate and any baggage, and accept only a valid span context.
      const links = previous && isSpanContextValid(previous)
        ? [{ context: { traceId: previous.traceId, spanId: previous.spanId, traceFlags: previous.traceFlags } }]
        : [];
      span = tracing.tracer.startSpan(`meeting.${phase}`, { kind: SpanKind.INTERNAL, links }, tracing.parent ?? ROOT_CONTEXT);
    } catch { /* instrumentation is never required for a meeting */ }
  }
  try { return await run(); }
  catch (error) {
    try { span?.setAttribute("error.type", "error"); span?.setStatus({ code: SpanStatusCode.ERROR }); } catch { /* no raw errors */ }
    throw error;
  } finally { try { span?.end(); } catch { /* preserve graph outcome */ } }
}

/** One isolated participant turn. Only trace context, never baggage or graph state, is carried to inference. */
export function startMeetingParticipantSpan(tracing: MeetingWorkflowTracing | undefined) {
  let span: Span | undefined;
  let inference: import("@/features/telemetry").InferenceTracing | undefined;
  if (tracing) {
    try {
      const parentContext = tracing.parent ? trace.getSpanContext(tracing.parent) : undefined;
      const parent = parentContext && isSpanContextValid(parentContext)
        ? trace.setSpanContext(ROOT_CONTEXT, { traceId: parentContext.traceId, spanId: parentContext.spanId, traceFlags: parentContext.traceFlags })
        : ROOT_CONTEXT;
      span = tracing.tracer.startSpan("meeting.participant", { kind: SpanKind.INTERNAL }, parent);
      inference = { tracer: tracing.tracer, parent: trace.setSpan(ROOT_CONTEXT, span) };
    } catch { /* no effect on meeting execution */ }
  }
  return {
    inference,
    error() { try { span?.setAttribute("error.type", "error"); span?.setStatus({ code: SpanStatusCode.ERROR }); } catch { /* no raw exception */ } },
    end() { try { span?.end(); } catch { /* no effect on meeting execution */ } },
  };
}
