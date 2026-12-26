import "server-only";
import { type RegisteredToolEntry } from "@/ai/tools/contracts";
import { type HttpEgressDependencies } from "@/features/tooling";
import { createJiraProjectsTools } from "@/ai/tools/adapters/jira/projects";
import { createJiraIssueQueriesCreateTools } from "@/ai/tools/adapters/jira/issue-queries-create";
import { createJiraIssueChangesTools } from "@/ai/tools/adapters/jira/issue-changes";
import { createJiraVersionsTools } from "@/ai/tools/adapters/jira/versions";

export function createJiraTools(dependencies?: HttpEgressDependencies): readonly RegisteredToolEntry[] {
  return [
    ...createJiraProjectsTools(dependencies),
    ...createJiraIssueQueriesCreateTools(dependencies),
    ...createJiraIssueChangesTools(dependencies),
    ...createJiraVersionsTools(dependencies),
  ];
}

export const JIRA_TOOLS: readonly RegisteredToolEntry[] = createJiraTools();
