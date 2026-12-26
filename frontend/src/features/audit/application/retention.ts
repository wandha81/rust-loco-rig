import type { ActionResult } from "@/shared/result";

export interface RetentionActor {
  id: number;
  name: string;
}

export interface RetentionOperator {
  operator: RetentionActor | null;
  state: string;
}

export interface RetentionDeps<W> {
  /** The fresh workspace the operator link is validated against. */
  workspace(): Promise<W>;
  /** `auth_users.is_operator` resolved against that workspace; never a request-supplied identity. */
  operator(workspace: W): Promise<RetentionOperator>;
  /** The existing wording for an unconfigured or invalid operator link. */
  operatorError(state: string, purpose: string): string;
  currentWindow(): Promise<number>;
  saveWindow(days: number): Promise<void>;
  /** Null when the window keeps everything. */
  cutoff(days: number): Date | null;
  recordWindow(input: { windowDays: number; cutoffAt: Date; actorId: number; actorName: string }): Promise<void>;
}

export interface MarkCandidate {
  source: string;
  ids: number[];
}

export interface ArchiveDeps<W> extends RetentionDeps<W> {
  candidates(cutoff: Date): Promise<MarkCandidate[]>;
  /** The one trail that carries its own archive column instead of a mark. */
  isMarkFree(source: string): boolean;
  archiveTelemetry(cutoff: Date): Promise<number>;
  recordArchive(input: {
    windowDays: number;
    cutoffAt: Date;
    rowCount: number;
    actorId: number;
    actorName: string;
    marks: { source: string; sourceId: number }[];
  }): Promise<number>;
}

export const KEEP_EVERYTHING_REFUSAL = "Retention is set to keep everything. Choose a window before archiving.";

/** Changes the window in force. Validated by the caller; `0` keeps everything. */
export async function saveRetentionWindow<W>(days: number, deps: RetentionDeps<W>): Promise<ActionResult> {
  const workspace = await deps.workspace();
  const resolved = await deps.operator(workspace);
  const actor = resolved.operator;
  if (!actor) return { ok: false, error: deps.operatorError(resolved.state, "change the retention window") };

  await deps.saveWindow(days);
  await deps.recordWindow({
    windowDays: days,
    cutoffAt: deps.cutoff(days) ?? new Date(),
    actorId: actor.id,
    actorName: actor.name,
  });
  return { ok: true, data: null };
}

/**
 * Hides every row older than the window. Append-only: the run is recorded, then one mark per
 * candidate — no trail row is updated or removed. Telemetry carries its own archive column, so
 * it is archived by that column and counted in the run's `rowCount` rather than marked.
 */
export async function archiveAuditTrail<W>(deps: ArchiveDeps<W>): Promise<ActionResult<{ runId: number; hidden: number }>> {
  const workspace = await deps.workspace();
  const resolved = await deps.operator(workspace);
  const actor = resolved.operator;
  if (!actor) return { ok: false, error: deps.operatorError(resolved.state, "archive audit rows") };

  const days = await deps.currentWindow();
  const cutoff = deps.cutoff(days);
  if (!cutoff) return { ok: false, error: KEEP_EVERYTHING_REFUSAL };

  const candidates = await deps.candidates(cutoff);
  const marked = candidates.filter((entry) => !deps.isMarkFree(entry.source));
  const hidden = candidates.reduce((sum, entry) => sum + entry.ids.length, 0);

  // Telemetry is archived by its own column before the run is recorded, so the run's
  // `rowCount` states everything that actually moved, marks and telemetry alike.
  const archivedCalls = await deps.archiveTelemetry(cutoff);
  const runId = await deps.recordArchive({
    windowDays: days,
    cutoffAt: cutoff,
    rowCount: hidden,
    actorId: actor.id,
    actorName: actor.name,
    marks: marked.flatMap(({ source, ids }) => ids.map((sourceId) => ({ source, sourceId }))),
  });

  return { ok: true, data: { runId, hidden: hidden + archivedCalls } };
}
