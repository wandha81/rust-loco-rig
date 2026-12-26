import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { autoIncrementId, currentTimestampMs } from "./common";
import { agents } from "./agents";
import { projects } from "./projects";

/**
 * Verification links: a RIMORA project's link to one RASQ-Ai test target
 * (0..n per project). No FK cascade to `projects` — removal archives, links
 * stay readable.
 */
export const verificationLinks = sqliteTable("verification_links", {
  id: autoIncrementId(),
  projectId: integer("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "set null" }),
  targetRef: text("target_ref").notNull(), // opaque RASQ-Ai project id; never parsed
  targetName: text("target_name").notNull(), // operator-authored snapshot of the target name
  lane: text("lane").notNull().default("web"), // web | desktop | other — advisory display only
  archivedAt: integer("archived_at", { mode: "timestamp_ms" }),
  createdAt: currentTimestampMs("created_at"),
}, (t) => [
  index("verification_links_project_idx").on(t.projectId),
  uniqueIndex("verification_links_project_target_idx").on(t.projectId, t.targetRef),
]);

/**
 * Verification snapshots: append-only, one row per pull. Never updated.
 * `latest` per link = MAX(fetched_at, id).
 */
export const verificationSnapshots = sqliteTable("verification_snapshots", {
  id: autoIncrementId(),
  linkId: integer("link_id")
    .notNull()
    .references(() => verificationLinks.id, { onDelete: "set null" }),
  fetchedAt: integer("fetched_at", { mode: "timestamp_ms" }).notNull(),
  contractVersion: text("contract_version").notNull().default("rimora-verification.v1"),
  sourceVersion: text("source_version").notNull().default(""),
  targetRef: text("target_ref").notNull(),
  targetName: text("target_name").notNull(),
  targetSurface: text("target_surface").notNull().default("web"),
  coverageJson: text("coverage_json", { mode: "json" })
    .$type<{
      requirementDocs: number;
      requirements: number;
      cases: number;
      casesTraced: number;
      workflows: number;
      workflowsRun: number;
    }>()
    .notNull()
    .default({ requirementDocs: 0, requirements: 0, cases: 0, casesTraced: 0, workflows: 0, workflowsRun: 0 }),
  truncatedJson: text("truncated_json", { mode: "json" })
    .$type<{ workflows: boolean; runs: boolean; runsOmitted: number }>()
    .notNull()
    .default({ workflows: false, runs: false, runsOmitted: 0 }),
  runsOmitted: integer("runs_omitted").notNull().default(0),
  verdict: text("verdict").notNull(), // verified | failed | inconclusive | stale — stored at write time
  verdictMethod: text("verdict_method").notNull().default("rimora-verification.v1"),
  evidenceDigest: text("evidence_digest").notNull().default(""), // sha-256 of the canonical snapshot payload
  actorId: integer("actor_id").references(() => agents.id, { onDelete: "set null" }),
  actorName: text("actor_name").notNull().default(""), // snapped at write — house rule
  createdAt: currentTimestampMs("created_at"),
}, (t) => [index("verification_snapshots_link_idx").on(t.linkId, t.fetchedAt)]);

/** Children of a snapshot, capped at 50 runs. */
export const verificationSnapshotRuns = sqliteTable("verification_snapshot_runs", {
  id: autoIncrementId(),
  snapshotId: integer("snapshot_id")
    .notNull()
    .references(() => verificationSnapshots.id, { onDelete: "cascade" }),
  runRef: text("run_ref").notNull(),
  workflowRef: text("workflow_ref").notNull(),
  executor: text("executor").notNull(), // playwright | dry_run | desktop_robotjs | desktop_mock
  runVerdict: text("run_verdict").notNull(), // RASQ precedence, kept on the run
  statusCountsJson: text("status_counts_json", { mode: "json" })
    .$type<{ passed: number; failed: number; warning: number; needsReview: number; skipped: number; error: number }>()
    .notNull()
    .default({ passed: 0, failed: 0, warning: 0, needsReview: 0, skipped: 0, error: 0 }),
  startedAt: integer("started_at", { mode: "timestamp_ms" }),
  finishedAt: integer("finished_at", { mode: "timestamp_ms" }),
}, (t) => [index("verification_snapshot_runs_snapshot_idx").on(t.snapshotId)]);
