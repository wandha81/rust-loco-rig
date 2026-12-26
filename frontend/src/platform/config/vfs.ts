/**
 * SDLC virtual-filesystem configuration reads, following the `delegation.ts` pattern: the
 * exact-literal gates are read here, once per call, so feature code never touches
 * `process.env` for the VFS (and these reads stay outside the env-read ratchet).
 * Every value defaults off — only the exact literal `"true"` enables a gate.
 * Read per invocation on purpose: the flag must stay observable per request.
 */
export function sdlcVfsArtifactsEnabled(): boolean {
  return process.env.SDLC_VFS_ENABLED === "true" && process.env.SDLC_VFS_ARTIFACTS_ENABLED === "true";
}

/** Optional override for where VFS artifact files live on disk; defaults to `<cwd>/data/vfs`. */
export function sdlcVfsStorageDir(): string | undefined {
  const value = process.env.SDLC_VFS_STORAGE_DIR;
  return value && value.trim() ? value.trim() : undefined;
}
