/** Pure naming and validation rules; no filesystem, database or server-only dependency. */
import path from "node:path";

export const AI_CALL_BODY_KINDS = ["request", "response"] as const;
export const AI_CALL_BODY_STORAGE = ["inline", "file", "none"] as const;
export const AI_CALL_BLOB_READ_MAX_BYTES = 8 * 1024 * 1024;
type BodyKind = (typeof AI_CALL_BODY_KINDS)[number];
interface BodyMeta { callId: string; provider: string; modelId: string; workflow: string }

export function safeNameSegment(value: string, maxChars = 60): string {
  return value.replace(/[^A-Za-z0-9._-]/g, "-").replace(/-+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "").slice(0, maxChars).replace(/[-.]+$/g, "") || "unknown";
}

export function bodyFileName(kind: BodyKind, createdAt: Date, meta: BodyMeta): string {
  if (!/^[A-Za-z0-9-]{8,64}$/.test(meta.callId)) throw new Error("Invalid call id");
  if (!AI_CALL_BODY_KINDS.includes(kind)) throw new Error("Invalid body kind");
  const iso = createdAt.toISOString();
  const time = iso.slice(11, 19).replaceAll(":", "");
  const provider = ["openai", "anthropic", "google", "opencode", "opencode_payg"].includes(meta.provider) ? meta.provider : "unknown";
  const workflow = ["chat", "scrum", "meeting", "sdlc_report", "tools", "employee_chat"].includes(meta.workflow) ? meta.workflow : "chat";
  return `${kind === "request" ? "REQ" : "RES"}_${time}-${meta.callId}-${provider}-${safeNameSegment(meta.modelId)}-${workflow}.dat`;
}

export function bodyRelPath(kind: BodyKind, createdAt: Date, meta: BodyMeta): string {
  const iso = createdAt.toISOString();
  return `ai_calls/${kind}/${iso.slice(0, 4)}/${iso.slice(5, 7)}/${iso.slice(8, 10)}/${bodyFileName(kind, createdAt, meta)}`;
}

export function isBodyRelPath(value: unknown): value is string {
  return typeof value === "string" && value.endsWith(".dat") && !value.includes("..") &&
    /^ai_calls\/(request|response)\/\d{4}\/\d{2}\/\d{2}\/[A-Za-z0-9._-]{1,200}\.dat$/.test(value);
}

export function blobRootFromEnv(env: NodeJS.ProcessEnv = process.env): string {
  return path.resolve(env.AI_CALL_BLOB_ROOT || path.join(process.cwd(), "data"));
}
