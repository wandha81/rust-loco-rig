import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { isSafeExecRelPath } from "./sandbox-exec-paths";
import { envValue } from "@/platform/config/env";

/**
 * One-shot sandbox.v2 transport for the isolated per-run execution worker
 * (sandbox-worker/exec_server.py, opt-in `sandbox-exec` Compose profile).
 *
 * Mirrors `sandbox-transport.ts` (sandbox.v1) exactly in security posture:
 * single attempt, HMAC-SHA256 signed request/response with the `sandbox.v2`
 * protocol literal bound into every canonical field, bounded response reads,
 * strict closed-schema response validation, client-side patch-digest
 * re-verification, and NO retries and NO fallback to the sidecar, the v1
 * worker, the host tool harness, or any host CLI. In production the only
 * accepted target is the internal `sandbox-exec-worker:8080` service.
 */

const VERSION = "sandbox.v2";
const PATH = "/v2/execute";
const ID = /^[A-Za-z0-9_-]{16,64}$/;
const MAX_BODY_BYTES = 16_777_216;
const MAX_RESPONSE_BYTES = 6_291_456;
const MAX_PATCH_BYTES = 1_048_576;
const MAX_STREAM_BYTES = 262_144;
const MAX_CHECKS = 8;
const MAX_PATCH_FILES = 256;
const SHA256 = /^[a-f0-9]{64}$/;
const SIGNAL_NAME = /^[A-Z]{2,15}$/;

/**
 * Compiled tool ids mirrored from sandbox-worker/toolchain.py (TOOLCHAIN keys).
 * The worker re-validates every selection against its own compiled manifest and
 * the operator allowlist; this mirror only prevents obviously-uncompilable ids
 * from ever leaving the control plane.
 */
export const SANDBOX_EXEC_COMPILED_TOOLS = ["build", "lint", "selftest", "test", "typecheck"] as const;
export type SandboxExecToolId = (typeof SANDBOX_EXEC_COMPILED_TOOLS)[number];

export class SandboxExecClientError extends Error {
  constructor(readonly code: "sandbox_unavailable" | "sandbox_unauthentic") {
    super(code === "sandbox_unauthentic" ? "Sandbox exec response rejected." : "Sandbox exec unavailable.");
    this.name = "SandboxExecClientError";
  }
}

const b64 = (data: Buffer) => data.toString("base64url");
const canonical = (fields: string[], body: Buffer) =>
  Buffer.from([...fields, createHash("sha256").update(body).digest("hex")].join("\n"), "ascii");

async function readBounded(response: Response, limit: number): Promise<Buffer> {
  const reader = response.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new Error("response too large");
      }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks, size);
  } finally {
    reader.releaseLock();
  }
}

function keysFromEnv() {
  const raw = envValue("SANDBOX_EXEC_AUTH_KEYRING") ?? "";
  const active = envValue("SANDBOX_EXEC_AUTH_ACTIVE_KEY_ID") ?? "";
  if (!raw || raw.length > 2048 || !/^[a-z0-9_-]{1,32}$/.test(active)) throw new SandboxExecClientError("sandbox_unavailable");
  const keys = new Map<string, Buffer>();
  for (const entry of raw.split(",")) {
    const [id, secret, extra] = entry.split(":");
    if (extra !== undefined || !/^[a-z0-9_-]{1,32}$/.test(id) || !/^[A-Za-z0-9_-]{43}$/.test(secret) || keys.has(id)) {
      throw new SandboxExecClientError("sandbox_unavailable");
    }
    const decoded = Buffer.from(secret, "base64url");
    if (decoded.length !== 32 || b64(decoded) !== secret) throw new SandboxExecClientError("sandbox_unavailable");
    keys.set(id, decoded);
  }
  if (!keys.has(active)) throw new SandboxExecClientError("sandbox_unavailable");
  return { keys, active };
}

/** Internal transport primitive: one shot, signed response only, no retries or local fallback. */
export async function executeSandboxExecTransportOnce(input: {
  request: Record<string, unknown> & { requestId: string };
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<Record<string, unknown>> {
  if (!ID.test(input.request.requestId)) throw new SandboxExecClientError("sandbox_unavailable");
  const base = envValue("SANDBOX_EXEC_WORKER_URL");
  if (envValue("SANDBOX_EXEC_ENABLED") !== "true" || !base) throw new SandboxExecClientError("sandbox_unavailable");
  const origin = new URL(base);
  const url = new URL(PATH, origin);
  const localTestHost = envValue("NODE_ENV") !== "production" && ["localhost", "127.0.0.1"].includes(origin.hostname);
  const productionWorker = origin.hostname === "sandbox-exec-worker" && origin.port === "8080";
  if (origin.protocol !== "http:" || origin.username || origin.password || origin.search || origin.hash
    || !(localTestHost || productionWorker)) throw new SandboxExecClientError("sandbox_unavailable");

  const principal = input.request.principal as Record<string, unknown> | undefined;
  const allowedProjects = new Set((envValue("SANDBOX_EXEC_ALLOWED_PROJECTS") ?? "").split(",").filter(Boolean).map((id) => Number(id)));
  const allowedTools = new Set((envValue("SANDBOX_EXEC_ALLOWED_TOOLS") ?? "").split(",").filter(Boolean));
  const tools = input.request.tools;
  if (!principal || typeof principal !== "object"
    || !Number.isSafeInteger(principal.agentId) || !Number.isSafeInteger(principal.projectId)
    || !allowedProjects.has(principal.projectId as number)
    || !Array.isArray(tools) || tools.length < 1 || tools.length > MAX_CHECKS) throw new SandboxExecClientError("sandbox_unavailable");
  for (const tool of tools as Array<Record<string, unknown>>) {
    if (!tool || typeof tool !== "object" || typeof tool.id !== "string"
      || !(SANDBOX_EXEC_COMPILED_TOOLS as readonly string[]).includes(tool.id) || !allowedTools.has(tool.id)
      || !Array.isArray(tool.args) || (tool.args as unknown[]).length > 16
      || !(tool.args as unknown[]).every((arg) => typeof arg === "string" && (arg as string).length <= 255)
      || typeof tool.cwd !== "string" || (tool.cwd !== "." && !isSafeExecRelPath(tool.cwd))) {
      throw new SandboxExecClientError("sandbox_unavailable");
    }
  }
  const { keys, active } = keysFromEnv();
  const secret = keys.get(active)!;
  const body = Buffer.from(JSON.stringify(input.request));
  if (body.length > MAX_BODY_BYTES) throw new SandboxExecClientError("sandbox_unavailable");
  const trace = b64(randomBytes(18));
  const nonce = b64(randomBytes(18));
  const stamp = String(Math.floor(Date.now() / 1000));
  const signHeaders = (path: string, method: string, requestId: string, reqTrace: string, reqNonce: string, timestamp: string, payload: Buffer) => {
    const mac = b64(createHmac("sha256", secret).update(canonical([VERSION, "request", method, path, active, requestId, reqTrace, reqNonce, timestamp], payload)).digest());
    return { "content-type": "application/json", "x-sandbox-key-id": active,
      "x-sandbox-request-id": requestId, "x-sandbox-trace-id": reqTrace,
      "x-sandbox-nonce": reqNonce, "x-sandbox-timestamp": timestamp,
      authorization: `Sandbox-HMAC-SHA256 ${mac}` };
  };
  const timeoutMs = input.timeoutMs ?? 130_000;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 660_000) throw new SandboxExecClientError("sandbox_unavailable");
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort();
  input.signal?.addEventListener("abort", abortFromCaller, { once: true });
  if (input.signal?.aborted) controller.abort();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  let bytes: Buffer;
  let responseReceived = false;
  try {
    response = await fetch(url, { method: "POST", headers: signHeaders(PATH, "POST", input.request.requestId, trace, nonce, stamp, body),
      body, signal: controller.signal, cache: "no-store", redirect: "error" });
    responseReceived = true;
    bytes = await readBounded(response, MAX_RESPONSE_BYTES);
  } catch {
    // A timeout/cancel sends one best-effort authenticated cancel. Execution is never retried or run locally.
    if (controller.signal.aborted) {
      const cancelBody = Buffer.from(JSON.stringify({ requestId: input.request.requestId }));
      const cancelTrace = b64(randomBytes(18));
      const cancelNonce = b64(randomBytes(18));
      const cancelStamp = String(Math.floor(Date.now() / 1000));
      try {
        await fetch(new URL("/v2/cancel", base), { method: "POST", headers: signHeaders("/v2/cancel", "POST", input.request.requestId, cancelTrace, cancelNonce, cancelStamp, cancelBody),
          body: cancelBody, signal: AbortSignal.timeout(1000), cache: "no-store", redirect: "error" });
      } catch { /* bounded best effort; the worker's own deadline still applies */ }
    }
    if (responseReceived && !controller.signal.aborted) throw new SandboxExecClientError("sandbox_unauthentic");
    throw new SandboxExecClientError("sandbox_unavailable");
  } finally {
    clearTimeout(timer);
    input.signal?.removeEventListener("abort", abortFromCaller);
  }
  if (bytes.length > MAX_RESPONSE_BYTES) throw new SandboxExecClientError("sandbox_unauthentic");
  const keyId = response.headers.get("x-sandbox-key-id") ?? "";
  const responseKey = keys.get(keyId);
  const responseTrace = response.headers.get("x-sandbox-trace-id") ?? "";
  const responseRequest = response.headers.get("x-sandbox-request-id") ?? "";
  const bodyHash = createHash("sha256").update(bytes).digest("hex");
  const advertisedHash = response.headers.get("x-sandbox-body-sha256") ?? "";
  const mac = response.headers.get("x-sandbox-signature") ?? "";
  if (!responseKey || responseTrace !== trace || responseRequest !== input.request.requestId || bodyHash !== advertisedHash || !/^[A-Za-z0-9_-]{43}$/.test(mac)) {
    throw new SandboxExecClientError("sandbox_unauthentic");
  }
  const responseFields = [VERSION, "response", "POST", PATH, active, keyId, input.request.requestId, trace, nonce, String(response.status)];
  const expected = createHmac("sha256", responseKey).update(canonical(responseFields, bytes)).digest();
  const received = Buffer.from(mac, "base64url");
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) throw new SandboxExecClientError("sandbox_unauthentic");
  let parsed: unknown;
  try { parsed = JSON.parse(bytes.toString("utf8")); } catch { throw new SandboxExecClientError("sandbox_unauthentic"); }
  if (response.status !== 200 || !parsed || typeof parsed !== "object") throw new SandboxExecClientError("sandbox_unauthentic");
  validateResult(parsed as Record<string, unknown>, input);
  return parsed as Record<string, unknown>;
}

function validateResult(result: Record<string, unknown>, input: { request: Record<string, unknown> }): void {
  const fail = () => { throw new SandboxExecClientError("sandbox_unauthentic"); };
  const exactKeys = (value: Record<string, unknown>, keys: string[]) => {
    if (Object.keys(value).sort().join(",") !== [...keys].sort().join(",")) fail();
  };
  exactKeys(result, ["checks", "contractVersion", "durationMs", "patch", "requestId", "status", "workspace"]);
  if (result.contractVersion !== VERSION || result.requestId !== input.request.requestId) fail();
  if (!["succeeded", "failed", "cancelled", "timed_out"].includes(String(result.status))) fail();
  if (!Number.isInteger(result.durationMs) || (result.durationMs as number) < 0) fail();

  const workspace = result.workspace as Record<string, unknown>;
  if (!workspace || typeof workspace !== "object") fail();
  exactKeys(workspace, ["cleanedUp", "id"]);
  if (typeof workspace.id !== "string" || workspace.id.length === 0 || workspace.id.length > 128 || workspace.cleanedUp !== true) fail();

  const checks = result.checks;
  const requestedTools = (input.request.tools ?? []) as unknown[];
  if (!Array.isArray(checks) || checks.length !== requestedTools.length || checks.length > MAX_CHECKS) fail();
  for (const check of checks as Array<Record<string, unknown>>) {
    if (!check || typeof check !== "object") fail();
    exactKeys(check, ["durationMs", "exitCode", "id", "signal", "stderr", "stdout", "truncated"]);
    if (typeof check.id !== "string" || !(SANDBOX_EXEC_COMPILED_TOOLS as readonly string[]).includes(check.id)) fail();
    if (!(check.exitCode === null || (Number.isInteger(check.exitCode) && (check.exitCode as number) >= 0 && (check.exitCode as number) <= 255))) fail();
    if (!(check.signal === null || (typeof check.signal === "string" && SIGNAL_NAME.test(check.signal)))) fail();
    if (typeof check.stdout !== "string" || Buffer.byteLength(check.stdout) > MAX_STREAM_BYTES) fail();
    if (typeof check.stderr !== "string" || Buffer.byteLength(check.stderr) > MAX_STREAM_BYTES) fail();
    if (!Number.isInteger(check.durationMs) || (check.durationMs as number) < 0) fail();
    const truncated = check.truncated as Record<string, unknown>;
    if (!truncated || typeof truncated !== "object") fail();
    exactKeys(truncated, ["stderr", "stdout"]);
    if (typeof truncated.stdout !== "boolean" || typeof truncated.stderr !== "boolean") fail();
  }

  const patch = result.patch;
  if (patch === null) return;
  if (!patch || typeof patch !== "object") fail();
  exactKeys(patch as Record<string, unknown>, ["bytes", "diff", "files", "redacted", "sha256"]);
  const value = patch as Record<string, unknown>;
  if (typeof value.sha256 !== "string" || !SHA256.test(value.sha256)) fail();
  if (typeof value.diff !== "string" || Buffer.byteLength(value.diff) > MAX_PATCH_BYTES) fail();
  if (!Number.isInteger(value.bytes) || (value.bytes as number) < 0 || (value.bytes as number) > MAX_PATCH_BYTES) fail();
  if (value.bytes !== Buffer.byteLength(value.diff as string)) fail();
  if (typeof value.redacted !== "boolean") fail();
  // Cryptographic binding: the advertised digest must equal the delivered diff bytes.
  if (createHash("sha256").update(value.diff as string, "utf8").digest("hex") !== value.sha256) fail();
  const files = value.files;
  if (!Array.isArray(files) || files.length > MAX_PATCH_FILES) fail();
  for (const file of files as Array<Record<string, unknown>>) {
    if (!file || typeof file !== "object") fail();
    exactKeys(file, ["addedLines", "change", "path", "removedLines"]);
    if (typeof file.path !== "string" || !isSafeExecRelPath(file.path)) fail();
    if (!["added", "modified", "deleted"].includes(String(file.change))) fail();
    if (!Number.isInteger(file.addedLines) || (file.addedLines as number) < 0) fail();
    if (!Number.isInteger(file.removedLines) || (file.removedLines as number) < 0) fail();
  }
}