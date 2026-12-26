import "server-only";
import { type RegisteredToolEntry } from "@/ai/tools/contracts";
import { type HttpEgressDependencies } from "@/features/tooling";
import { createGitHubRepositoriesTools } from "@/ai/tools/adapters/github/repositories";
import { createGitHubBranchesContentsTools } from "@/ai/tools/adapters/github/branches-contents";
import { createGitHubIssuesTools } from "@/ai/tools/adapters/github/issues";
import { createGitHubPullsReleasesTools } from "@/ai/tools/adapters/github/pulls-releases";

export function createGitHubTools(dependencies?: HttpEgressDependencies): readonly RegisteredToolEntry[] {
  return [
    ...createGitHubRepositoriesTools(dependencies),
    ...createGitHubBranchesContentsTools(dependencies),
    ...createGitHubIssuesTools(dependencies),
    ...createGitHubPullsReleasesTools(dependencies),
  ];
}

export const GITHUB_TOOLS: readonly RegisteredToolEntry[] = createGitHubTools();
