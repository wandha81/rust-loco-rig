import "server-only";
import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { PROJECT_KIND_LABEL, priorityLevelLabel } from "@/features/projects";
import { isRank } from "@/shared/rank";;
import { logDelegationWarning } from "./operational-log";
import { sdlcVfsArtifactsEnabled } from "@/platform/config/vfs";
import {versionedOperation} from "@/features/delivery/server/version-actions";

/**
 * Kickoff-approval scaffolding for the versioned SDLC VFS (artifacts mount).
 *
 * When a human approves the delegation kickoff — the project's initial start — three kinds of
 * markdown land under `<project_code>/planning/<version_folder>/`:
 *
 *   1. `<YYYYMMDD-HHMM>-<code>-Initial.md`      — the project-start manifest (dates, lead,
 *      CTO, delegated workflow steps) marking the initial start of the project;
 *   2. `<YYYYMMDD-HHMM>-<code>-Kickoff.md`      — the approved CTO/lead kickoff document;
 *   3. `<tool>/<YYYYMMDD-HHMM>-<code>-<tool>-Initial.md` — one folder per tool family that
 *      was actually called during the run (the same principal + time-window correlation the
 *      cockpit's Tools tab uses), each holding an initial record of those calls.
 *
 * The version folder is `v0001` on a clean phase and counts up if one already exists, so the
 * directory carries an explicit version code on top of the VFS's per-file versioning. Writes
 * go through `versionedOperation`, which enforces project membership, audience, quotas and
 * append-only versions. Everything here is best-effort: with `SDLC_VFS_ENABLED` and
 * `SDLC_VFS_ARTIFACTS_ENABLED` off (the default) this is a no-op, and failures are reported
 * without ever failing the approval that triggered them.
 */

export interface StartDocumentStep {
  phase?: string | null;
  agentId?: number | null;
  agentName?: string | null;
  label?: string;
}

export interface StartDocumentPlan {
  project: {
    code: string;
    name: string;
    kind: string;
    priorityLevel: number;
    startDate: string;
    dueDate: string;
  };
  cto: { id: number; name: string } | null;
  lead: { id: number; name: string } | null;
  steps: StartDocumentStep[];
}

export interface ProjectStartDocumentsInput {
  runId: string;
  plan: StartDocumentPlan;
  document: { summary: string; body: string };
}

export interface ProjectStartDocumentsResult {
  /** Stored artifact paths, relative to `<code>/<phase>/`. */
  written: string[];
  errors: string[];
  skipped: boolean;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type RunRow = typeof s.projectDelegationRuns.$inferSelect;

/** The SDLC phase that owns the initial project plan. */
const PHASE = "planning";
/** Same principal + time-window correlation the delegation cockpit's Tools tab uses. */
const TOOL_WINDOW_SLACK_MS = 5 * 60_000;
const MAX_TOOL_CALLS = 200;
const MAX_TABLE_ROWS = 40;

/** UTC `YYYYMMDD-HHMM` stamp for filenames (minute precision, no local time). */
function utcStamp(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}-${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}`;
}

/** `v0001` on a clean phase; one past the highest existing `vNNNN/` folder otherwise. */
async function nextVersionFolder(tx: Tx, projectId: number): Promise<string> {
  const rows = await tx.select({ path: s.sdlcArtifacts.path }).from(s.sdlcArtifacts)
    .where(and(eq(s.sdlcArtifacts.projectId, projectId), eq(s.sdlcArtifacts.phase, PHASE)));
  let highest = 0;
  for (const row of rows) {
    const match = /^v(\d{1,6})\//.exec(row.path);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return `v${String(highest + 1).padStart(4, "0")}`;
}

/** Tool family folder = the tool name's prefix (`github.issues.create` → `github`). */
function familyOf(toolName: string): string | null {
  const family = (toolName.split(".")[0] ?? "").toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  return family && family.length <= 64 ? family : null;
}

interface ObservedCall {
  toolName: string;
  status: string;
  createdAt: Date;
}

/** Tool calls by the run's principals inside the run's time window, grouped by family. */
async function loadRunToolCalls(tx: Tx, run: RunRow, stepAgentIds: Array<number | null | undefined>): Promise<Map<string, ObservedCall[]>> {
  const principalIds = [...new Set(
    [run.ctoAgentId, run.leadAgentId, ...stepAgentIds]
      .filter((id): id is number => typeof id === "number" && Number.isSafeInteger(id)),
  )];
  const grouped = new Map<string, ObservedCall[]>();
  if (!principalIds.length) return grouped;
  const windowStart = new Date(run.createdAt.getTime() - TOOL_WINDOW_SLACK_MS);
  const windowEnd = new Date((run.completedAt ?? new Date()).getTime() + TOOL_WINDOW_SLACK_MS);
  const rows = await tx.select({
    toolName: s.toolExecutionRequests.toolName,
    status: s.toolExecutionRequests.status,
    createdAt: s.toolExecutionRequests.createdAt,
  }).from(s.toolExecutionRequests)
    .where(and(
      inArray(s.toolExecutionRequests.principalAgentId, principalIds),
      gte(s.toolExecutionRequests.createdAt, windowStart),
      lte(s.toolExecutionRequests.createdAt, windowEnd),
    ))
    .orderBy(asc(s.toolExecutionRequests.createdAt))
    .limit(MAX_TOOL_CALLS);
  for (const row of rows) {
    const family = familyOf(row.toolName);
    if (!family) continue;
    const calls = grouped.get(family) ?? [];
    calls.push({ toolName: row.toolName, status: String(row.status), createdAt: row.createdAt });
    grouped.set(family, calls);
  }
  return grouped;
}

function startManifest(input: ProjectStartDocumentsInput, stamp: string, approvedAt: Date): string {
  const { plan, runId } = input;
  const kind = PROJECT_KIND_LABEL[plan.project.kind as keyof typeof PROJECT_KIND_LABEL] ?? plan.project.kind;
  const stepRows = plan.steps.length
    ? plan.steps.map((step, index) =>
        `| ${index + 1} | ${step.label ?? "—"} | ${step.phase ?? "—"} | ${step.agentName ?? "unassigned"} |`).join("\n")
    : "| — | — | — | no workflow steps were configured |";
  return [
    `# Project start — ${plan.project.code}`,
    "",
    `- **Project:** ${plan.project.code} — ${plan.project.name}`,
    `- **Kind:** ${kind} · **Priority:** ${priorityLevelLabel(plan.project.priorityLevel)}`,
    `- **Dates:** ${plan.project.startDate} → ${plan.project.dueDate}`,
    `- **CTO:** ${plan.cto?.name ?? "unavailable"} · **Lead:** ${plan.lead?.name ?? "unassigned"}`,
    `- **Kickoff approved:** ${approvedAt.toISOString()}`,
    `- **Delegation run:** ${runId}`,
    `- **Delegated steps:** ${plan.steps.length}`,
    "",
    "## Delegated workflow steps",
    "",
    "| # | Step | Phase | Owner |",
    "| --- | --- | --- | --- |",
    stepRows,
    "",
    "---",
    "",
    `Initial document marking the start of ${plan.project.code} (file stamp ${stamp} UTC).`,
    "Written to the versioned SDLC VFS at kickoff approval.",
    "",
  ].join("\n");
}

function kickoffDocument(input: ProjectStartDocumentsInput, approvedAt: Date): string {
  const { plan, document, runId } = input;
  return [
    `# Kickoff document — ${plan.project.code}`,
    "",
    `- **Project:** ${plan.project.code} — ${plan.project.name}`,
    "- **Source:** CTO and lead delegation",
    `- **Approved:** ${approvedAt.toISOString()}`,
    `- **Run:** ${runId}`,
    "",
    document.summary.trim(),
    "",
    "---",
    "",
    document.body.trim(),
    "",
  ].join("\n");
}

function toolRecord(
  input: ProjectStartDocumentsInput,
  family: string,
  calls: ObservedCall[],
  stamp: string,
  approvedAt: Date,
): string {
  const { plan, runId } = input;
  const rows = calls.slice(0, MAX_TABLE_ROWS).map((call) =>
    `| \`${call.toolName}\` | ${call.status} | ${call.createdAt.toISOString()} |`).join("\n");
  const overflow = calls.length > MAX_TABLE_ROWS ? `\n\n_${calls.length - MAX_TABLE_ROWS} more call(s) not listed._` : "";
  return [
    `# ${family} — initial tool record for ${plan.project.code}`,
    "",
    `- **Project:** ${plan.project.code} — ${plan.project.name}`,
    `- **Tool family:** ${family}`,
    `- **Created:** ${stamp} UTC`,
    `- **Delegation run:** ${runId} (kickoff approved ${approvedAt.toISOString()})`,
    "",
    "## Tool calls observed during the run",
    "",
    "| Tool | Status | At (UTC) |",
    "| --- | --- | --- |",
    rows + overflow,
    "",
    `This folder collects \`${family}\` artifacts for ${plan.project.code} as the project proceeds.`,
    "",
  ].join("\n");
}

/**
 * Write the initial-start documents for an approved kickoff. Never throws: every failure is
 * collected (and summarised in the operational log) so the approval itself can never be
 * undone by VFS scaffolding. Returns which stored paths were written for tests and logs.
 */
export async function writeProjectStartDocuments(input: ProjectStartDocumentsInput): Promise<ProjectStartDocumentsResult> {
  if (!sdlcVfsArtifactsEnabled()) return { written: [], errors: [], skipped: true };
  const { runId, plan, document } = input;
  const code = plan.project.code?.trim() ?? "";
  if (!code || !document?.body?.trim()) {
    return { written: [], errors: ["missing project code or kickoff document"], skipped: false };
  }
  let result: ProjectStartDocumentsResult;
  try {
    result = await db.transaction(async (tx) => {
      const written: string[] = [];
      const errors: string[] = [];
      const [run] = await tx.select().from(s.projectDelegationRuns)
        .where(eq(s.projectDelegationRuns.runId, runId)).limit(1);
      if (!run) return { written, errors: ["delegation run not found"], skipped: false };

      // Author preference: lead → CTO → a step owner; must be a live project member because
      // the artifacts mount checks membership and audience on every write.
      const candidateIds = [...new Set(
        [plan.lead?.id, plan.cto?.id, ...plan.steps.map((step) => step.agentId)]
          .filter((id): id is number => typeof id === "number" && Number.isSafeInteger(id)),
      )];
      const members = await tx.select({ agentId: s.projectMembers.agentId }).from(s.projectMembers)
        .where(eq(s.projectMembers.projectId, run.projectId));
      const memberIds = new Set(members.map((row) => row.agentId));
      const agents = candidateIds.length
        ? await tx.select().from(s.agents).where(inArray(s.agents.id, candidateIds))
        : [];
      const author = candidateIds
        .map((id) => agents.find((agent) => agent.id === id && !agent.isRetired && memberIds.has(id)))
        .find((agent) => agent !== undefined);
      if (!author || !isRank(author.rank)) {
        return { written, errors: ["no member agent available to author the VFS documents"], skipped: false };
      }

      const principal = { agentId: author.id, rank: author.rank, threadId: run.threadId };
      const now = new Date();
      const stamp = utcStamp(now);
      const approvedAt = run.completedAt ?? now;
      const versionFolder = await nextVersionFolder(tx, run.projectId);
      const put = async (relativePath: string, content: string) => {
        const fullPath = `${code}/${PHASE}/${versionFolder}/${relativePath}`;
        const outcome = await versionedOperation(tx, principal, "artifacts", fullPath, "write", { content });
        if ("error" in outcome) errors.push(`${relativePath}: ${outcome.error}`);
        else written.push(`${versionFolder}/${relativePath}`);
      };

      await put(`${stamp}-${code}-Initial.md`, startManifest(input, stamp, approvedAt));
      await put(`${stamp}-${code}-Kickoff.md`, kickoffDocument(input, approvedAt));

      const grouped = await loadRunToolCalls(tx, run, plan.steps.map((step) => step.agentId));
      for (const [family, calls] of grouped) {
        await put(`${family}/${stamp}-${code}-${family}-Initial.md`, toolRecord(input, family, calls, stamp, approvedAt));
      }
      return { written, errors, skipped: false };
    });
  } catch (error) {
    result = {
      written: [],
      errors: [error instanceof Error ? error.name : "initial document write failed"],
      skipped: false,
    };
  }
  if (result.errors.length) {
    logDelegationWarning("project start VFS documents incomplete", result.errors.join("; ").slice(0, 400));
  }
  return result;
}
