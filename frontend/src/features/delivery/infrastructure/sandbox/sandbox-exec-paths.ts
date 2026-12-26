import "server-only";

/**
 * Shared sandbox.v2 path/content rules for the isolated execution worker client.
 *
 * Pure module (zero DB/session/child-process imports) so the control-plane client,
 * the transport response validator, and the governance tests all enforce exactly
 * one definition. Mirrors `exec_contract._relative_path` / the text rules in
 * sandbox-worker/exec_contract.py — the two lists are kept in sync deliberately
 * (sandbox-worker/README.md documents the pairing).
 */

const SAFE_SEGMENT = /^[A-Za-z0-9_.-]{1,64}$/;
const FORBIDDEN_SEGMENTS = new Set([".git", ".hg", ".svn"]);
const FORBIDDEN_BASENAMES = new Set([
  ".env", ".npmrc", ".netrc", ".pypirc", ".git-credentials", ".gitconfig",
  "id_rsa", "id_ed25519", "id_ecdsa", "id_dsa",
]);
const FORBIDDEN_SUFFIXES = [".pem", ".key", ".p12", ".pfx", ".p8"];
const CONTROL_CHARS = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/;
const MAX_PATH_DEPTH = 10;

/** Workspace-relative path rule: no traversal, no absolute paths, no VCS/env/key material. */
export function isSafeExecRelPath(value: unknown): value is string {
  if (typeof value !== "string" || !value || value.length > 255 || value.includes("\\")) return false;
  if (/[\x00-\x1F\x7F]/.test(value)) return false;
  const parts = value.split("/");
  if (parts.length > MAX_PATH_DEPTH) return false;
  for (const part of parts) {
    if (part === "" || part === "." || part === ".." || part.startsWith("-") || !SAFE_SEGMENT.test(part)) return false;
    if (FORBIDDEN_SEGMENTS.has(part)) return false;
  }
  const basename = parts[parts.length - 1];
  if (FORBIDDEN_BASENAMES.has(basename) || basename.startsWith(".env.")) return false;
  return !FORBIDDEN_SUFFIXES.some((suffix) => basename.toLowerCase().endsWith(suffix));
}

/** Staged content is text-only: no NUL bytes and no C0 controls other than tab/LF/CR. */
export function isExecPlainText(value: unknown): value is string {
  return typeof value === "string" && !CONTROL_CHARS.test(value);
}