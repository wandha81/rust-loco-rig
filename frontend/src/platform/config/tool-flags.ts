/**
 * Tool-harness flag reads (N3.4 slice 1). Owned by `platform/config` so the policy table in
 * `ai/tools/policy.ts` never touches `process.env` for these gates. Semantics are unchanged:
 * every gate is off by default and only its exact literal enables it (`"1"` for the harness and
 * capability switches, `"true"` for the SDLC delegation master switch). Read per call on purpose,
 * so flips are observable per request.
 */

/** Capability name → the exact-literal flag that enables it. Map (not an object) so unknown names cannot hit prototype keys. */
const TOOL_CAPABILITY_FLAGS: ReadonlyMap<string, string> = new Map([
  ["files", "TOOL_FILES_ENABLED"],
  ["database", "TOOL_DATABASE_ENABLED"],
  ["cli", "TOOL_CLI_ENABLED"],
  ["http", "TOOL_HTTP_ENABLED"],
  ["media", "TOOL_MEDIA_ENABLED"],
  // Delegation spends other bots' model calls, so it gets its own switch rather than riding on
  // an existing capability.
  ["delegation", "TOOL_DELEGATION_ENABLED"],
  ["rimora", "TOOL_RIMORA_API_ENABLED"],
  ["github", "TOOL_GITHUB_ENABLED"],
  ["jira", "TOOL_JIRA_ENABLED"],
  ["google_drive", "TOOL_GOOGLE_DRIVE_ENABLED"],
]);

/** The tool harness master switch. Off unless `TOOL_HARNESS_ENABLED` is exactly `"1"`. */
export function toolHarnessEnabled(): boolean {
  return process.env.TOOL_HARNESS_ENABLED === "1";
}

/** A capability's own switch. Unknown capabilities are never enabled. */
export function toolCapabilityFlagEnabled(capability: string): boolean {
  const name = TOOL_CAPABILITY_FLAGS.get(capability);
  return name !== undefined && process.env[name] === "1";
}

/** SDLC delegation master switch. Off unless `SDLC_DELEGATION_ENABLED` is exactly `"true"`. */
export function sdlcDelegationMasterEnabled(): boolean {
  return process.env.SDLC_DELEGATION_ENABLED === "true";
}
