import { cliRunTool } from "@/ai/tools/adapters/cli";
import { DELEGATION_TOOLS } from "@/ai/tools/adapters/delegation";
import { DATABASE_TOOLS } from "@/ai/tools/adapters/database/index";
import { FILE_TOOLS } from "@/ai/tools/adapters/files";
import { GITHUB_TOOLS } from "@/ai/tools/adapters/github";
import { GOOGLE_DRIVE_TOOLS } from "@/ai/tools/adapters/google-drive";
import { HTTP_TOOLS } from "@/ai/tools/adapters/http";
import { JIRA_TOOLS } from "@/ai/tools/adapters/jira";
import { RIMORA_API_TOOLS } from "@/ai/tools/adapters/rimora";
import { RIMORA_WORKFLOW_TOOLS } from "@/ai/tools/adapters/rimora/workflows";
import { MEDIA_TOOLS } from "@/ai/tools/adapters/media";
import type { RegisteredToolEntry } from "@/ai/tools/contracts";

/** Immutable code-owned registry. No runtime registration API. */
export const TOOLS: readonly RegisteredToolEntry[] = Object.freeze([
  ...FILE_TOOLS,
  ...DATABASE_TOOLS,
  cliRunTool,
  ...HTTP_TOOLS,
  ...MEDIA_TOOLS,
  ...DELEGATION_TOOLS,
  ...RIMORA_API_TOOLS,
  ...GITHUB_TOOLS,
  ...JIRA_TOOLS,
  ...GOOGLE_DRIVE_TOOLS,
  // Appended last on purpose: existing group order is a frozen positional contract.
  ...RIMORA_WORKFLOW_TOOLS,
]);

export function getTool(name: string, version: number): RegisteredToolEntry | undefined {
  return TOOLS.find((tool) => tool.name === name && tool.version === version);
}

export function listTools(): RegisteredToolEntry[] {
  return [...TOOLS];
}
