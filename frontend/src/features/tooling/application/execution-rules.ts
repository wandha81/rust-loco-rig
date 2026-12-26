/**
 * Tool execution rules (N4.1 slice 4): the pure decisions taken after a tool has produced a value,
 * extracted from `infrastructure/orchestrator-execution.ts`. The infrastructure serializes the value
 * (inside its own error boundary, so a cyclic value still becomes an internal failure) and measures
 * its bytes; these functions decide. No database, no framework, no `ai/` import.
 */

export interface ExecutionRejection {
  readonly category: "validation";
  readonly detail: string;
}

/**
 * Rejects a result that is not JSON or exceeds the tool's byte limit. `serialized` is the output of
 * `JSON.stringify(value)` (undefined when the value has no JSON form); `byteLength` is its UTF-8 size.
 * Returns null when the result may be stored.
 */
export function resultRejection(serialized: string | undefined, byteLength: number, maxResultBytes: number): ExecutionRejection | null {
  if (typeof serialized !== "string") return { category: "validation", detail: "The tool returned a non-JSON result." };
  if (byteLength > maxResultBytes) {
    return { category: "validation", detail: `Tool result exceeds the ${maxResultBytes}-byte limit.`.slice(0, 500) };
  }
  return null;
}

export type TerminalOutcome =
  | { readonly kind: "succeeded" }
  | { readonly kind: "failed"; readonly category: string; readonly statusCode: 400 | 403 };

/** The terminal status and the public HTTP code for an execution. A denied failure is 403; any other failure is 400. */
export function terminalOutcome(failure: { category: string } | null): TerminalOutcome {
  if (failure === null) return { kind: "succeeded" };
  return { kind: "failed", category: failure.category, statusCode: failure.category === "denied" ? 403 : 400 };
}
