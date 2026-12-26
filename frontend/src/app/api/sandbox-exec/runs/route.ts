import { z } from "zod";
import { requireStaffAccess } from "@/features/identity";
import { readBoundedRequestText, RequestBodyTooLarge } from "@/platform/http/request-body";
import { sandboxRunOutcome } from "@/features/delivery/domain/run-outcome";
import {
  executeAuthorizedSandboxExecRun,
  isExecPlainText,
  isSafeExecRelPath,
} from "@/features/delivery/infrastructure/sandbox/sandbox-exec-client";
import {
  SANDBOX_EXEC_COMPILED_TOOLS,
  SandboxExecClientError,
} from "@/features/delivery/infrastructure/sandbox/sandbox-exec-transport";
import { envValue } from "@/platform/config/env";

export const dynamic = "force-dynamic";

/**
 * Staff-facing HTTP caller for sandbox.v2 bounded execution runs.
 *
 * Fail-closed order at ingress (all existing client gates remain unchanged and
 * are re-enforced inside `executeAuthorizedSandboxExecRun`):
 *   1. Exact-literal flags `SANDBOX_EXEC_ENABLED === "true"` AND
 *      `SANDBOX_EXEC_GOVERNANCE_ENABLED === "true"` (both default off) — zero
 *      side effects when off.
 *   2. Real staff session via `requireStaffAccess()` (`mode === "session"`;
 *      demo mode and unauthenticated requests are refused with 401).
 *   3. Bounded JSON body + strict Zod validation of every request field.
 *   4. Delegation to `executeAuthorizedSandboxExecRun` (which re-checks
 *      session, flags, project/tool allowlists, non-archived project, and
 *      non-retired member before making a single signed HTTP call).
 *
 * Returned patch artifacts are strictly review-only (`reviewOnly: true`): this
 * route never auto-applies patches, never writes tool output to the host
 * workspace, and never invokes host CLIs, the sidecar, or sandbox.v1.
 */

const MAX_REQUEST_BODY_BYTES = 13_107_200;
const MAX_RESPONSE_DIFF_BYTES = 262_144;
const MAX_RESPONSE_STREAM_BYTES = 131_072;

const SandboxExecFileSchema = z
  .object({
    path: z.string().refine(isSafeExecRelPath, "unsafe_path"),
    content: z.string().refine(isExecPlainText, "non_text_content"),
  })
  .strict();

const SandboxExecToolSchema = z
  .object({
    id: z.enum(SANDBOX_EXEC_COMPILED_TOOLS),
    args: z.array(z.string().max(255)).max(16).optional(),
    cwd: z
      .string()
      .refine((value) => value === "." || isSafeExecRelPath(value), "unsafe_cwd")
      .optional(),
  })
  .strict();

const SandboxExecRunRequestSchema = z
  .object({
    projectId: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    agentId: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    files: z.array(SandboxExecFileSchema).min(1).max(256),
    changes: z.array(SandboxExecFileSchema).max(64).optional(),
    deletedPaths: z
      .array(z.string().refine(isSafeExecRelPath, "unsafe_path"))
      .max(64)
      .optional(),
    tools: z.array(SandboxExecToolSchema).min(1).max(8),
    timeoutMs: z.number().int().min(1_000).max(600_000).optional(),
  })
  .strict();

function boundUtf8(value: unknown, maxBytes: number): string {
  if (typeof value !== "string") return "";
  if (Buffer.byteLength(value, "utf8") <= maxBytes) return value;
  return Buffer.from(value, "utf8").subarray(0, maxBytes).toString("utf8");
}

function formatReviewOnlyRun(result: Record<string, unknown>): Record<string, unknown> {
  const rawChecks = Array.isArray(result.checks) ? result.checks : [];
  const checks = rawChecks.slice(0, 8).map((entry) => {
    const check = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
    return {
      id: typeof check.id === "string" ? check.id : "",
      exitCode: typeof check.exitCode === "number" ? check.exitCode : null,
      signal: typeof check.signal === "string" ? check.signal : null,
      stdout: boundUtf8(check.stdout, MAX_RESPONSE_STREAM_BYTES),
      stderr: boundUtf8(check.stderr, MAX_RESPONSE_STREAM_BYTES),
      truncated: check.truncated ?? { stdout: false, stderr: false },
      durationMs: typeof check.durationMs === "number" ? check.durationMs : 0,
    };
  });

  const rawPatch =
    result.patch && typeof result.patch === "object"
      ? (result.patch as Record<string, unknown>)
      : null;
  const patch = rawPatch
    ? {
        sha256: typeof rawPatch.sha256 === "string" ? rawPatch.sha256 : "",
        bytes: typeof rawPatch.bytes === "number" ? rawPatch.bytes : 0,
        diff: boundUtf8(rawPatch.diff, MAX_RESPONSE_DIFF_BYTES),
        files: Array.isArray(rawPatch.files) ? rawPatch.files.slice(0, 64) : [],
        redacted: Boolean(rawPatch.redacted),
      }
    : null;

  const rawWorkspace =
    result.workspace && typeof result.workspace === "object"
      ? (result.workspace as Record<string, unknown>)
      : null;

  return {
    contractVersion: result.contractVersion,
    requestId: result.requestId,
    status: result.status,
    durationMs: result.durationMs,
    checks,
    patch,
    workspace: rawWorkspace
      ? {
          id: rawWorkspace.id,
          cleanedUp: Boolean(rawWorkspace.cleanedUp),
        }
      : null,
  };
}

/** Map a finished run onto HTTP: only a succeeded run is `ok: true` (N2.2). */
function runResponse(result: Record<string, unknown>): Response {
  const outcome = sandboxRunOutcome(result.status);
  if (!outcome.ok) {
    return Response.json(
      { ok: false, error: outcome.error, reviewOnly: true, run: formatReviewOnlyRun(result) },
      { status: outcome.httpStatus, headers: { "cache-control": "no-store" } },
    );
  }
  return Response.json(
    { ok: true, reviewOnly: true, run: formatReviewOnlyRun(result) },
    { status: 200, headers: { "cache-control": "no-store" } },
  );
}

export async function POST(request: Request): Promise<Response> {
  if (
    envValue("SANDBOX_EXEC_ENABLED") !== "true" ||
    envValue("SANDBOX_EXEC_GOVERNANCE_ENABLED") !== "true"
  ) {
    return Response.json(
      { ok: false, error: "sandbox_unavailable" },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }

  let access;
  try {
    access = await requireStaffAccess();
  } catch {
    return Response.json(
      { ok: false, error: "unauthorized" },
      { status: 401, headers: { "cache-control": "no-store" } },
    );
  }
  if (access.mode !== "session") {
    return Response.json(
      { ok: false, error: "unauthorized" },
      { status: 401, headers: { "cache-control": "no-store" } },
    );
  }

  let rawBody: unknown;
  try {
    const text = await readBoundedRequestText(request, MAX_REQUEST_BODY_BYTES);
    rawBody = JSON.parse(text);
  } catch (error) {
    if (error instanceof RequestBodyTooLarge) {
      return Response.json(
        { ok: false, error: "payload_too_large" },
        { status: 413, headers: { "cache-control": "no-store" } },
      );
    }
    return Response.json(
      { ok: false, error: "invalid_json" },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  const parsed = SandboxExecRunRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return Response.json(
      { ok: false, error: "invalid_request" },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  try {
    const result = await executeAuthorizedSandboxExecRun({
      ...parsed.data,
      signal: request.signal,
    });
    // N2.2: transport acceptance is not execution success. Only a succeeded run is ok; the review-only
    // detail is still returned so the caller can see what happened, but never as `ok: true`.
    return runResponse(result);
  } catch (error) {
    if (error instanceof SandboxExecClientError) {
      const status = error.code === "sandbox_unauthentic" ? 502 : 503;
      return Response.json(
        { ok: false, error: error.code },
        { status, headers: { "cache-control": "no-store" } },
      );
    }
    return Response.json(
      { ok: false, error: "sandbox_unavailable" },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
}

export async function GET(): Promise<Response> {
  return Response.json(
    { ok: false, error: "method_not_allowed" },
    { status: 405, headers: { allow: "POST", "cache-control": "no-store" } },
  );
}
