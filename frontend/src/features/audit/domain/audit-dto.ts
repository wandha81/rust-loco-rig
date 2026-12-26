/** Audit log vocabulary, retention windows and DTOs (moved from the lib/types hub in WP4 slice 4f). */

/* ---------- audit ---------- */

export const AUDIT_SOURCES = [
  "project_activity",
  "status_request",
  "standup",
  "meeting",
  "context",
  "finance",
  "revenue",
  "verification",
  "audit",
  "approval_request",
  "remote_execution",
  "enterprise_reset",
  "ai_call",
  "tool_execution",
] as const;

export type AuditSource = (typeof AUDIT_SOURCES)[number];

export const AUDIT_SOURCE_LABEL: Record<AuditSource, string> = {
  project_activity: "Project activity",
  status_request: "Status request",
  standup: "Stand-up",
  meeting: "Meeting",
  context: "Context document",
  finance: "Finance",
  revenue: "Revenue",
  verification: "Verification evidence",
  /** The retention runs themselves, so the log audits its own archiving. */
  audit: "Retention",
  /** Remote approval requests created through messaging or email channels. */
  approval_request: "Remote approval",
  /** Remote execution jobs triggered from messaging or email channels. */
  remote_execution: "Remote execution",
  enterprise_reset: "Enterprise reset",
  /** Harness telemetry: one row per provider attempt. Compact summary only — detail lives on `/ai-calls`. */
  ai_call: "AI call",
  /** Terminal controlled-tool executions; argument/result bodies are never added to the audit projection. */
  tool_execution: "Tool execution",
};

/** Archived rows are hidden from the default list but never removed from the trail. */
export const AUDIT_STATES = ["active", "archived", "all"] as const;
export type AuditState = (typeof AUDIT_STATES)[number];

export const AUDIT_STATE_LABEL: Record<AuditState, string> = {
  active: "Active only",
  archived: "Archived only",
  all: "Active and archived",
};

/** Retention windows in days; 0 keeps everything. Stored in `assistant_settings.audit_retention`. */
export const RETENTION_WINDOWS = [30, 90, 180, 365, 0] as const;
export type RetentionWindow = (typeof RETENTION_WINDOWS)[number];
export const RETENTION_DEFAULT_DAYS: RetentionWindow = 365;

export function retentionLabel(days: number): string {
  if (!Number.isFinite(days) || days <= 0) return "Keep everything";
  return `${days} days`;
}

export interface RetentionTrailDTO {
  source: AuditSource;
  label: string;
  total: number;
  /** Rows newer than the cutoff. */
  inside: number;
  /** Rows older than the cutoff — the archive candidate set. */
  outside: number;
  /** Rows a previous run already hid. */
  archived: number;
  oldestAt: string | null;
  newestAt: string | null;
}

export interface AuditRetentionRunDTO {
  id: number;
  kind: "archive" | "window";
  windowDays: number;
  cutoff: string;
  rowCount: number;
  actorName: string;
  createdAt: string;
}

export interface RetentionOverviewDTO {
  windowDays: number;
  windowLabel: string;
  /** Null when the window is "never". */
  cutoff: string | null;
  trails: RetentionTrailDTO[];
  totals: { total: number; inside: number; outside: number; archived: number };
  /** Rows the next archive run would hide, excluding rows already archived. */
  candidates: number;
  runs: AuditRetentionRunDTO[];
}

/** One immutable audit row, normalised from an append-only trail. */
export interface AuditEntryDTO {
  /** Source-prefixed id, stable across pagination and used as the CSV id column. */
  key: string;
  source: AuditSource;
  /**
   * Stable identity of the actor for this row: `id-<bot>` when the trail stores an actor
   * id, `name-<encoded name>` when it does not. Two bots that share a name therefore keep
   * separate records, and the name never stands in for an id.
   */
  actorKey: string;
  /** Primary key inside the source trail, so an archive mark can hide exactly this record. */
  sourceId: number;
  /** Hidden by a retention run. The row is still there; only the default list omits it. */
  archived: boolean;
  at: string;
  actorId: number | null;
  actorName: string;
  /**
   * `recorded` — the name was snapshotted on the trail row at write time;
   * `resolved` — the row predates the snapshot and the name is resolved from the roster now;
   * `none` — the row has no actor (system work) or the bot is gone with no snapshot.
   */
  actorNameSource: "recorded" | "resolved" | "none";
  projectId: number | null;
  projectCode: string | null;
  action: string;
  detail: string;
  href: string;
}

export interface AuditQuery {
  projectId: number | null;
  /** An actor key from `AuditEntryDTO.actorKey`, or "" for everyone. Never a bare name. */
  actor: string;
  source: AuditSource | "all";
  state: AuditState;
  from: string;
  to: string;
  page: number;
}

/** One selectable actor: a bot id when the trail has one, otherwise the recorded name. */
export interface AuditActorOptionDTO {
  key: string;
  name: string;
  count: number;
  /** True when the key is an id, so the label can show it and duplicates stay distinct. */
  hasId: boolean;
}

/** The focused view for one actor, built from the same normalised trail as the list. */
export interface AuditActorPageDTO {
  key: string;
  name: string;
  nameSource: "recorded" | "resolved" | "none";
  actorId: number | null;
  /** The bot as it stands on the roster today, when it still exists. */
  current: { name: string; title: string; rank: string; department: string } | null;
  total: number;
  archived: number;
  first: { at: string; action: string } | null;
  last: { at: string; action: string } | null;
  trails: { source: AuditSource; label: string; count: number }[];
  projects: { id: number; code: string; count: number }[];
  /** Other bots on the roster that currently share this display name. */
  sameName: { id: number; name: string; title: string }[];
  entries: AuditEntryDTO[];
  filteredTotal: number;
  page: number;
  pageSize: number;
  pages: number;
}

export interface AuditPageDTO {
  entries: AuditEntryDTO[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
  /** Every actor in the trail, keyed by id where one exists, for the filter select. */
  actors: AuditActorOptionDTO[];
  /** How many rows in the current filtered set a retention run has hidden. */
  archived: number;
}
