/** Offline, dry-run-first body relocation. Never deletes body files or writes audit_runs. */
import { createHash } from "node:crypto";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {client} from "@/platform/db/client";
import { bodyRelPath } from "@/lib/ai-call-body-format";
import { readBodyFile, resolveBlobRoot, writeBodyFile } from "@/lib/ai-call-bodies";

const report = { startedAt: new Date().toISOString(), mode: "dry-run", scanned: 0, written: 0, updated: 0, skipped: 0, failed: 0, failures: [], bodies: [], orphans: 0 };
const sha = (text) => createHash("sha256").update(text, "utf8").digest("hex");
let reportPath;
let currentCallId = "";
const failure = (reason) => { throw new Error(reason); };

function options(args) {
  const out = { apply: false, verify: false, restore: false, dryRun: false, limit: Number.MAX_SAFE_INTEGER, id: null };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (["--apply", "--verify", "--restore", "--dry-run"].includes(arg)) out[{ "--apply": "apply", "--verify": "verify", "--restore": "restore", "--dry-run": "dryRun" }[arg]] = true;
    else if (["--limit", "--id", "--report"].includes(arg)) {
      const value = args[++i];
      if (!value || value.startsWith("--")) failure("invalid_arguments");
      if (arg === "--limit") {
        out.limit = Number(value);
        if (!Number.isSafeInteger(out.limit) || out.limit < 1) failure("invalid_limit");
      } else if (arg === "--id") out.id = value;
      else reportPath = value;
    } else failure("invalid_arguments");
  }
  if ((out.dryRun && out.apply) || (out.verify && (out.apply || out.restore || out.dryRun)) || (out.restore && !out.apply)) failure("conflicting_modes");
  return out;
}

function checkMetadata(row, req, res) {
  if (row.body_truncated) return;
  if (req && sha(req) !== row.request_hash) failure("request_hash_mismatch");
  if (res && Buffer.byteLength(res, "utf8") !== row.response_bytes) failure("response_bytes_mismatch");
}

async function fileTexts(row) {
  const req = row.request_body === null ? null : await readBodyFile(row.request_body);
  const res = row.response_body === null ? null : await readBodyFile(row.response_body);
  if ((row.request_body !== null && req === null) || (row.response_body !== null && res === null)) failure("missing_or_unreadable_body");
  checkMetadata(row, req, res);
  return { req, res };
}

async function relocate(row) {
  const meta = { callId: row.call_id, provider: row.provider, modelId: row.model_id, workflow: row.workflow };
  let reqPath, resPath;
  try {
    reqPath = row.request_body === null ? null : bodyRelPath("request", new Date(row.created_at), meta);
    resPath = row.response_body === null ? null : bodyRelPath("response", new Date(row.created_at), meta);
  } catch { failure("invalid_row_identity"); }
  for (const [rel, text] of [[reqPath, row.request_body], [resPath, row.response_body]]) {
    if (rel === null) continue;
    if (!await writeBodyFile(rel, text)) failure("body_write_failed");
    report.written++;
    if (await readBodyFile(rel) !== text) failure("read_back_mismatch");
  }
  checkMetadata(row, row.request_body, row.response_body);
  return { req: reqPath, res: resPath };
}

function recordHashes(row, req, res) {
  report.bodies.push({ callId: row.call_id, requestSha256: req === null ? null : sha(req), responseSha256: res === null ? null : sha(res) });
}

async function countOrphans(references) {
  const root = resolveBlobRoot();
  if (!root) failure("invalid_blob_root");
  async function walk(dir) {
    let entries;
    try { entries = await readdir(path.join(root, dir), { withFileTypes: true }); }
    catch (error) { if (error.code === "ENOENT") return; failure("orphan_scan_failed"); }
    for (const entry of entries) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) await walk(rel);
      else if (entry.isFile() && entry.name.endsWith(".dat") && !references.has(rel)) report.orphans++;
    }
  }
  await walk("ai_calls/request");
  await walk("ai_calls/response");
}

try {
  const opts = options(process.argv.slice(2));
  report.mode = opts.verify ? "verify" : opts.restore ? "restore" : opts.apply ? "apply" : "dry-run";
  const storage = opts.verify || opts.restore ? "file" : "inline";
  const references = new Set();
  let cursorTime = -Number.MAX_SAFE_INTEGER;
  let cursorId = 0;
  while (report.scanned < opts.limit) {
    // Write transactions cover the whole batch, including verify-before-clear. On any failure,
    // all column updates in this batch roll back; already-written files remain as evidence.
    const tx = opts.apply ? await client.transaction("write") : null;
    try {
      const executor = tx ?? client;
      const selected = await executor.execute({
        sql: `SELECT * FROM ai_calls WHERE body_storage = ?
          ${storage === "inline" ? "AND (request_body IS NOT NULL OR response_body IS NOT NULL)" : ""}
          ${opts.id ? "AND call_id = ?" : ""}
          AND (created_at > ? OR (created_at = ? AND id > ?))
          ORDER BY created_at, id LIMIT ?`,
        args: [storage, ...(opts.id ? [opts.id] : []), cursorTime, cursorTime, cursorId, Math.min(100, opts.limit - report.scanned)],
      });
      if (!selected.rows.length) { if (tx) await tx.commit(); break; }
      let updates = 0;
      for (const row of selected.rows) {
        currentCallId = row.call_id;
        report.scanned++;
        cursorTime = row.created_at;
        cursorId = row.id;
        if (!opts.apply && !opts.verify) {
          // Validate naming but never create a directory or file during a dry run.
          try { bodyRelPath("request", new Date(row.created_at), { callId: row.call_id, provider: row.provider, modelId: row.model_id, workflow: row.workflow }); }
          catch { failure("invalid_row_identity"); }
          report.skipped++;
          continue;
        }
        if (opts.verify) {
          for (const rel of [row.request_body, row.response_body]) if (rel !== null) references.add(rel);
          try {
            const { req, res } = await fileTexts(row);
            recordHashes(row, req, res);
          } catch (error) {
            report.failed++;
            report.failures.push({ callId: row.call_id, reason: error.message });
          }
          continue;
        }
        const { req, res } = opts.restore ? await fileTexts(row) : await relocate(row);
        recordHashes(row, opts.restore ? req : row.request_body, opts.restore ? res : row.response_body);
        const result = await executor.execute({
          sql: `UPDATE ai_calls SET request_body = ?, response_body = ?, body_storage = ?
            WHERE id = ? AND body_storage = ? AND request_body IS ? AND response_body IS ?`,
          args: [req, res, opts.restore ? "inline" : "file", row.id, storage, row.request_body, row.response_body],
        });
        if (result.rowsAffected !== 1) failure("row_changed");
        updates++;
      }
      if (tx) await tx.commit();
      report.updated += updates;
    } catch (error) {
      if (tx) await tx.rollback();
      throw error;
    } finally { tx?.close(); }
  }
  if (opts.verify && !opts.id && opts.limit === Number.MAX_SAFE_INTEGER) await countOrphans(references);
} catch (error) {
  // Only our fixed labels are surfaced, never native error messages, paths or body bytes.
  const labels = new Set(["invalid_arguments", "invalid_limit", "conflicting_modes", "request_hash_mismatch", "response_bytes_mismatch", "missing_or_unreadable_body", "invalid_row_identity", "body_write_failed", "read_back_mismatch", "row_changed", "invalid_blob_root", "orphan_scan_failed"]);
  report.failed++;
  report.failures.push({ callId: currentCallId, reason: labels.has(error.message) ? error.message : "operation_failed" });
} finally {
  client.close();
}
if (reportPath) {
  try {
    await mkdir(path.dirname(path.resolve(reportPath)), { recursive: true });
    await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });
  } catch {
    report.failed++;
    report.failures.push({ callId: "", reason: "report_write_failed" });
  }
}
console.log(JSON.stringify(report, null, 2));
if (report.failed) process.exitCode = 1;
