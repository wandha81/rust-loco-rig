/**
 * Tool execution outcome view (N4.1 slice 6): the pure projection from a stored request row to the
 * outcome DTO that the harness returns. Persistence supplies the row; this module only shapes it.
 * Generic over the status and error-category types so it imports nothing from `ai/` or the database.
 */
export interface StoredOutcomeRow<S, E> {
  requestId: string;
  toolName: string;
  status: S;
  resultJson: unknown;
  errorCategory: E | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ToolOutcomeView<S, E> {
  requestId: string;
  toolName: string;
  status: S;
  resultJson?: unknown;
  errorCategory?: E | null;
  createdAt: string;
  updatedAt: string;
}

/** `resultJson` is present only when the stored value is not null; `errorCategory` only when truthy. */
export function toToolOutcomeView<S, E>(row: StoredOutcomeRow<S, E>): ToolOutcomeView<S, E> {
  return {
    requestId: row.requestId,
    toolName: row.toolName,
    status: row.status,
    ...(row.resultJson !== null ? { resultJson: row.resultJson } : {}),
    ...(row.errorCategory ? { errorCategory: row.errorCategory } : {}),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
