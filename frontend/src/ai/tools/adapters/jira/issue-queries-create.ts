import "server-only";
import { requireJiraActiveBot as requireActiveBot, requireJiraProjectManagerBot as requireProjectManagerBot, recordJiraLinkedActivity as recordLinkedActivity } from "@/features/tooling";
import { argumentObject, eraseRegisteredTool, InvalidToolArgumentError, type RegisteredTool, type RegisteredToolEntry } from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";
import { type HttpEgressDependencies } from "@/features/tooling";
import { defineTool } from "@/ai/tools/define-tool";
import { z } from "zod";
import { vendorInput, projectVendorWire } from "@/ai/tools/adapters/vendor-input";
import {
  TIMEOUT_MS,
  jiraBaseUrl,
  jiraApiVersion,
  allowedProjects,
  assertProjectKeyAllowed,
  projectKeyFromIssueKey,
  parseProjectKey,
  parseIssueKey,
  parseText,
  optionalRimoraProject,
  parseStringArray,
  formatRichTextForJira,
  extractTextFromJiraField,
  jiraRequest,
  withJiraAuth,
  enc,
  issueBrowseUrl,
} from "./support";
import { resolveJiraIssueType } from "./issue-type";

export function createJiraIssueQueriesCreateTools(dependencies?: HttpEgressDependencies): readonly RegisteredToolEntry[] {
  type IssuesSearchInput = { jql?: string; projectKey?: string; maxResults: number };
  const issuesSearch: RegisteredTool<IssuesSearchInput, {
    total: number;
    issues: Array<{
      key: string;
      summary: string;
      issueType: string;
      status: string;
      priority: string;
      assignee: string;
      browseUrl: string;
    }>;
  }> = defineTool({
    name: "jira.issues.search",
    version: 1,
    description: "Search Jira issues by JQL or projectKey and return bounded issue summaries.",
    capability: "jira",
    risk: "read",
    approval: "never",
    timeoutMs: TIMEOUT_MS,
    maxResultBytes: 50_000,
    input: vendorInput<IssuesSearchInput>({
      jql: z.string().max(500).optional(),
      projectKey: z.string().optional(),
      maxResults: z.number().int().min(1).max(50).optional(),
    }, (value) => {
      const input = argumentObject(value, ["jql", "projectKey", "maxResults"]);
      const jql = input.jql === undefined ? undefined : parseText(input.jql, "jql", 1, 500);
      const projectKey = input.projectKey === undefined ? undefined : parseProjectKey(input.projectKey);
      if (!jql && !projectKey) throw new InvalidToolArgumentError("Provide jql or projectKey");
      const maxResults = input.maxResults === undefined ? 20 : Number(input.maxResults);
      if (!Number.isSafeInteger(maxResults) || maxResults < 1 || maxResults > 50) {
        throw new InvalidToolArgumentError("maxResults must be a whole number from 1 to 50");
      }
      return { ...(jql ? { jql } : {}), ...(projectKey ? { projectKey } : {}), maxResults };
    }),
    projectWireSchema: projectVendorWire,
    async execute(args) {
      if (args.projectKey) assertProjectKeyAllowed(args.projectKey);
      const base = jiraBaseUrl();
      const effectiveJql = args.jql
        ? args.projectKey
          ? `project = ${args.projectKey} AND (${args.jql})`
          : args.jql
        : `project = ${args.projectKey} ORDER BY updated DESC`;
      const params = new URLSearchParams({
        jql: effectiveJql,
        maxResults: String(args.maxResults),
        fields: "summary,issuetype,status,priority,assignee,project",
      });
      const endpoint = jiraApiVersion() === "2" ? `/search?${params.toString()}` : `/search/jql?${params.toString()}`;
      const data = await jiraRequest<{ total?: number; issues?: Array<Record<string, unknown>> }>("GET", endpoint, undefined, dependencies);
      const allowlist = allowedProjects();
      const issues = (Array.isArray(data?.issues) ? data.issues : [])
        .filter((issue) => {
          if (!allowlist) return true;
          const key = String(issue.key ?? "");
          return key.includes("-") && allowlist.has(projectKeyFromIssueKey(key).toUpperCase());
        })
        .map((issue) => {
          const fields = (issue.fields ?? {}) as Record<string, unknown>;
          const key = String(issue.key ?? "");
          return {
            key,
            summary: String(fields.summary ?? ""),
            issueType: String((fields.issuetype as { name?: unknown } | undefined)?.name ?? ""),
            status: String((fields.status as { name?: unknown } | undefined)?.name ?? ""),
            priority: String((fields.priority as { name?: unknown } | undefined)?.name ?? ""),
            assignee: String((fields.assignee as { displayName?: unknown } | undefined)?.displayName ?? "Unassigned"),
            browseUrl: issueBrowseUrl(base, key),
          };
        });
      return { total: typeof data?.total === "number" ? data.total : issues.length, issues };
    },
  });

  type IssuesGetInput = { issueKey: string };
  const issuesGet: RegisteredTool<IssuesGetInput, {
    key: string;
    summary: string;
    description: string;
    issueType: string;
    status: string;
    priority: string;
    labels: string[];
    assignee: string;
    browseUrl: string;
  }> = defineTool({
    name: "jira.issues.get",
    version: 1,
    description: "Read full bounded details for one Jira issue by key (e.g. RIMORA-12).",
    capability: "jira",
    risk: "read",
    approval: "never",
    timeoutMs: TIMEOUT_MS,
    maxResultBytes: 50_000,
    input: vendorInput<IssuesGetInput>({
      issueKey: z.string(),
    }, (value) => {
      const input = argumentObject(value, ["issueKey"]);
      return { issueKey: parseIssueKey(input.issueKey) };
    }),
    projectWireSchema: projectVendorWire,
    async execute(args) {
      assertProjectKeyAllowed(projectKeyFromIssueKey(args.issueKey));
      const base = jiraBaseUrl();
      const data = await jiraRequest<Record<string, unknown>>("GET", `/issue/${enc(args.issueKey)}`, undefined, dependencies);
      const fields = (data?.fields ?? {}) as Record<string, unknown>;
      return {
        key: String(data?.key ?? args.issueKey),
        summary: String(fields.summary ?? ""),
        description: extractTextFromJiraField(fields.description, 4_000),
        issueType: String((fields.issuetype as { name?: unknown } | undefined)?.name ?? ""),
        status: String((fields.status as { name?: unknown } | undefined)?.name ?? ""),
        priority: String((fields.priority as { name?: unknown } | undefined)?.name ?? ""),
        labels: Array.isArray(fields.labels) ? fields.labels.map(String).slice(0, 20) : [],
        assignee: String((fields.assignee as { displayName?: unknown } | undefined)?.displayName ?? "Unassigned"),
        browseUrl: issueBrowseUrl(base, String(data?.key ?? args.issueKey)),
      };
    },
  });

  type IssuesCreateInput = {
    projectKey: string;
    issueType: string;
    summary: string;
    description?: string;
    priority?: string;
    labels?: string[];
    parentKey?: string;
    assigneeAccountId?: string;
    rimoraProjectId?: number;
  };
  const issuesCreate: RegisteredTool<IssuesCreateInput, { id: string; key: string; summary: string; issueType: string; browseUrl: string }> = defineTool({
    name: "jira.issues.create",
    version: 1,
    description: "Create a Jira Epic, Story, Task, Bug, or Subtask after explicit operator approval.",
    capability: "jira",
    risk: "write",
    approval: "required",
    timeoutMs: TIMEOUT_MS,
    maxResultBytes: 50_000,
    input: vendorInput<IssuesCreateInput>({
      projectKey: z.string(),
      issueType: z.string().min(2).max(40).describe("e.g. Epic, Story, Task, Bug, Subtask."),
      summary: z.string().min(2).max(255),
      description: z.string().max(16000).optional(),
      priority: z.string().max(40).optional(),
      labels: z.array(z.string().max(50)).optional(),
      parentKey: z.string().describe("Optional parent Epic/Story issue key (e.g. RIMORA-1).").optional(),
      assigneeAccountId: z.string().max(128).optional(),
      rimoraProjectId: z.number().int().min(1).optional(),
    }, (value) => {
      const input = argumentObject(value, [
        "projectKey", "issueType", "summary", "description", "priority", "labels", "parentKey", "assigneeAccountId", "rimoraProjectId",
      ]);
      return {
        projectKey: parseProjectKey(input.projectKey),
        issueType: parseText(input.issueType, "issueType", 2, 40),
        summary: parseText(input.summary, "summary", 2, 255),
        ...(input.description !== undefined ? { description: parseText(input.description, "description", 0, 16_000) } : {}),
        ...(input.priority !== undefined ? { priority: parseText(input.priority, "priority", 1, 40) } : {}),
        ...(input.labels !== undefined ? { labels: parseStringArray(input.labels, "labels", 20, 50) } : {}),
        ...(input.parentKey !== undefined ? { parentKey: parseIssueKey(input.parentKey, "parentKey") } : {}),
        ...(input.assigneeAccountId !== undefined ? { assigneeAccountId: parseText(input.assigneeAccountId, "assigneeAccountId", 1, 128) } : {}),
        ...optionalRimoraProject(input.rimoraProjectId),
      };
    }),
    projectWireSchema: projectVendorWire,
    async execute(args, context) {
      const bot = await requireActiveBot(context.principal.agentId);
      await requireProjectManagerBot(bot, args.rimoraProjectId);
      assertProjectKeyAllowed(args.projectKey);
      if (args.parentKey) assertProjectKeyAllowed(projectKeyFromIssueKey(args.parentKey));
      const issueType = await resolveJiraIssueType(args.projectKey, args.issueType, dependencies);
      if (issueType.subtask && !args.parentKey) {
        throw new ToolExecutionError(
          "validation",
          `Issue type "${issueType.name}" is a subtask and requires parentKey.`,
        );
      }
      const fields: Record<string, unknown> = {
        project: { key: args.projectKey },
        issuetype: { id: issueType.id },
        summary: args.summary,
        ...(args.description !== undefined ? { description: formatRichTextForJira(args.description) } : {}),
        ...(args.priority ? { priority: { name: args.priority } } : {}),
        ...(args.labels ? { labels: args.labels } : {}),
        ...(args.parentKey ? { parent: { key: args.parentKey } } : {}),
        ...(args.assigneeAccountId ? { assignee: { accountId: args.assigneeAccountId } } : {}),
      };
      const created = await jiraRequest<{ id?: string; key?: string }>("POST", "/issue", { fields }, dependencies);
      const key = String(created?.key ?? "");
      const browseUrl = issueBrowseUrl(jiraBaseUrl(), key);
      await recordLinkedActivity(args.rimoraProjectId, bot, "jira_issue_created", `Created Jira ${issueType.name} ${key}: ${args.summary} (${browseUrl}).`);
      return { id: String(created?.id ?? ""), key, summary: args.summary, issueType: issueType.name, browseUrl };
    },
  });

  return [
    eraseRegisteredTool(withJiraAuth(issuesSearch, { projectKeyOf: (args) => args.projectKey })),
    eraseRegisteredTool(withJiraAuth(issuesGet, { projectKeyOf: (args) => projectKeyFromIssueKey(args.issueKey) })),
    eraseRegisteredTool(withJiraAuth(issuesCreate, { write: true, projectKeyOf: (args) => args.projectKey, rimoraProjectOf: (args) => args.rimoraProjectId })),
  ];
}
