import "server-only";
import { ToolExecutionError } from "@/features/tooling";
import { type HttpEgressDependencies } from "@/features/tooling";
import { jiraRequest, enc } from "./support";

interface JiraIssueTypeMeta {
  id?: unknown;
  name?: unknown;
  untranslatedName?: unknown;
  subtask?: unknown;
  hierarchyLevel?: unknown;
}

interface ResolvedJiraIssueType {
  id: string;
  name: string;
  subtask: boolean;
}

/**
 * Resolve the operator-supplied issue type against the project's create metadata.
 *
 * Jira accepts `issuetype: { name }` for simple cases but rejects names that are localised,
 * differently cased, or not enabled on the project's create screen. The create-meta endpoint
 * is authoritative; sending the resolved id avoids the `issuetype: Specify a valid issue
 * type` validation error. The older project-expanded endpoint is kept for Jira Server/DC.
 */
export async function resolveJiraIssueType(
  projectKey: string,
  requested: string,
  dependencies?: HttpEgressDependencies,
): Promise<ResolvedJiraIssueType> {
  let types: JiraIssueTypeMeta[] = [];
  try {
    const data = await jiraRequest<{ issueTypes?: JiraIssueTypeMeta[] }>(
      "GET",
      `/issue/createmeta/${enc(projectKey)}/issuetypes`,
      undefined,
      dependencies,
    );
    if (Array.isArray(data?.issueTypes)) types = data.issueTypes;
  } catch {
    // The modern endpoint is unavailable on older Jira Server/DC deployments.
  }

  if (!types.length) {
    const data = await jiraRequest<{ projects?: Array<{ issuetypes?: JiraIssueTypeMeta[] }> }>(
      "GET",
      `/issue/createmeta?projectKeys=${enc(projectKey)}&expand=projects.issuetypes`,
      undefined,
      dependencies,
    );
    types = data?.projects?.[0]?.issuetypes ?? [];
  }

  if (!types.length) {
    throw new ToolExecutionError(
      "validation",
      `Jira project ${projectKey} exposes no issue types for this account. Check the project's create screen and permissions.`,
    );
  }

  const wanted = requested.trim().toLowerCase();
  const match = types.find((type) => {
    const id = String(type.id ?? "").trim();
    const name = String(type.name ?? "").trim().toLowerCase();
    const untranslated = String(type.untranslatedName ?? "").trim().toLowerCase();
    return id === requested.trim() || name === wanted || (untranslated !== "" && untranslated === wanted);
  });

  if (!match || !String(match.id ?? "").trim()) {
    const available = types
      .map((type) => String(type.name ?? "").trim())
      .filter(Boolean)
      .slice(0, 20)
      .join(", ");
    throw new ToolExecutionError(
      "validation",
      `Issue type "${requested}" is not available in Jira project ${projectKey}. Available issue types: ${available || "none"}.`,
    );
  }

  return {
    id: String(match.id).trim(),
    name: String(match.name ?? requested).trim() || requested,
    subtask: match.subtask === true || Number(match.hierarchyLevel) < 0,
  };
}
