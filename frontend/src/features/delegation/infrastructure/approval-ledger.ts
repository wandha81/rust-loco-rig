import "server-only";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { desc } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { approvalTokenSecret } from "@/platform/config/observability";

/**
 * W1 ApprovalLedger writer (ADR-0030 §3.6): append-only, hash-chained, HMAC-signed
 * when a >=32-char approval secret is configured (signature then binds the chain;
 * without a secret the row is labelled `unsigned:` — still chained, never silently
 * presented as signed). Writers MUST call this inside the same transaction as the
 * gate transition, so a decision and its ledger proof commit or fail together.
 */

export interface ApprovalLedgerInput {
  gateId: string;
  threadId: string;
  checkpointId?: string | null;
  approverId: number | null;
  approverRole: string;
  decision: "APPROVE" | "REVISE" | "HOLD" | "REJECT" | "CANCEL";
  artifactHashes: Record<string, string>;
  justification?: string | null;
}

const GENESIS_PREV_HASH = "0".repeat(64);

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value as Record<string, unknown>).sort().map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export function computeEntryHash(input: ApprovalLedgerInput & { prevHash: string }): string {
  return createHash("sha256").update(canonical({
    gateId: input.gateId, threadId: input.threadId, checkpointId: input.checkpointId ?? null,
    approverId: input.approverId, approverRole: input.approverRole, decision: input.decision,
    artifactHashes: input.artifactHashes, justification: input.justification ?? null, prevHash: input.prevHash,
  }), "utf8").digest("hex");
}

export function signEntryHash(entryHash: string): string {
  const secret = approvalTokenSecret();
  if (!secret) return `unsigned:${entryHash.slice(0, 16)}`;
  return createHmac("sha256", secret).update(entryHash, "utf8").digest("hex");
}

/** Record one gate decision. Accepts a tx handle so it can join the transition transaction. */
export async function recordApproval(
  input: ApprovalLedgerInput,
  tx?: Parameters<Parameters<typeof db.transaction>[0]>[0],
): Promise<{ id: string; entryHash: string }> {
  const executor = tx ?? db;
  const [last] = await executor.select({ entryHash: s.approvalLedger.entryHash })
    .from(s.approvalLedger).orderBy(desc(s.approvalLedger.createdAt), desc(s.approvalLedger.entryHash)).limit(1);
  const prevHash = last?.entryHash ?? GENESIS_PREV_HASH;
  const entryHash = computeEntryHash({ ...input, prevHash });
  const id = randomUUID();
  await executor.insert(s.approvalLedger).values({
    id,
    gateId: input.gateId.slice(0, 160),
    threadId: input.threadId.slice(0, 200),
    checkpointId: input.checkpointId?.slice(0, 200) ?? null,
    approverId: input.approverId,
    approverRole: input.approverRole.slice(0, 80),
    decision: input.decision,
    artifactHashesJson: JSON.stringify(input.artifactHashes).slice(0, 4000),
    justification: input.justification?.slice(0, 500) ?? null,
    signature: signEntryHash(entryHash),
    prevHash,
    entryHash,
  });
  return { id, entryHash };
}

/** Verify the hash chain over the most recent `limit` rows (oldest-first recomputation). */
export async function verifyApprovalChain(limit = 500): Promise<{ ok: boolean; checked: number; brokenAt?: string }> {
  const rows = await db.select().from(s.approvalLedger).orderBy(desc(s.approvalLedger.createdAt)).limit(limit);
  const chronological = [...rows].reverse();
  let prev = GENESIS_PREV_HASH;
  // Rows before this window can chain from an unknown prev; only verify links inside it.
  for (const [index, row] of chronological.entries()) {
    if (index === 0 && chronological.length >= limit) { prev = row.entryHash; continue; }
    const hashes: Record<string, string> = JSON.parse(row.artifactHashesJson) as Record<string, string>;
    const expected = computeEntryHash({
      gateId: row.gateId, threadId: row.threadId, checkpointId: row.checkpointId,
      approverId: row.approverId, approverRole: row.approverRole, decision: row.decision,
      artifactHashes: hashes, justification: row.justification, prevHash: prev,
    });
    if (expected !== row.entryHash || row.prevHash !== prev) return { ok: false, checked: index + 1, brokenAt: row.id };
    prev = row.entryHash;
  }
  return { ok: true, checked: chronological.length };
}
