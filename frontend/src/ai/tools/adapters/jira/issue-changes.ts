import "server-only";
import { requireJiraActiveBot as requireActiveBot, requireJiraProjectManagerBot as requireProjectManagerBot, recordJiraLinkedActivity as recordLinkedActivity } from "@/features/tooling";
import {
  argumentObject,
  eraseRegisteredTool,
  InvalidToolArgumentError,
  type RegisteredTool,
  type RegisteredToolEntry,
  type JsonSchema,
} from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";
import { type HttpEgressDependencies } from "@/features/tooling";
import { defineTool } from "@/ai/tools/define-tool";
import { z } from "zod";
import { vendorInput, projectVendorWire } from "@/ai/tools/adapters/vendor-input";
import {
  TIMEOUT_MS,
  jiraBaseUrl,
  assertProjectKeyAllowed,
  projectKeyFromIssueKey,
  parseIssueKey,
  parseText,
  optionalRimoraProject,
  parseStringArray,
  formatRichTextForJira,
  jiraRequest,
  withJiraAuth,
  enc,
  issueBrowseUrl,
} from "./support";

export function createJiraIssueChangesTools(dependencies?: HttpEgressDependencies): readonly RegisteredToolEntry[] {
  // MCP uses a nullable type array instead of Zod's anyOf for unassignment.
  function projectIssueWire(schema: JsonSchema): JsonSchema {
    const fields = schema.properties!;
    const { anyOf } = fields.assigneeAccountId as JsonSchema & { anyOf: JsonSchema[] };
    fields.assigneeAccountId = { ...anyOf[0], type: ["string", "null"] };
    return projectVendorWire(schema);
  }

  type IssuesUpdateInput = {
    issueKey: string;
    summary?: string;
    description?: string;
    priority?: string;
    labels?: string[];
    assigneeAccountId?: string | null;
    rimoraProjectId?: number;
  };
  const issuesUpdate: RegisteredTool<IssuesUpdateInput, { key: string; updated: true; browseUrl: string }> = defineTool({
    name: "jira.issues.update",
    version: 1,
    description: "Update fields on an existing Jira issue after explicit operator approval.",
    capability: "jira",
    risk: "write",
    approval: "required",
    timeoutMs: TIMEOUT_MS,
    maxResultBytes: 50_000,
    input: vendorInput<IssuesUpdateInput>({
      issueKey: z.string(),
      summary: z.string().min(2).max(255).optional(),
      description: z.string().max(16000).optional(),
      priority: z.string().max(40).optional(),
      labels: z.array(z.string().max(50)).optional(),
      assigneeAccountId: z.string().max(128).nullable().optional(),
      rimoraProjectId: z.number().int().min(1).optional(),
    }, (value) => {
      const input = argumentObject(value, ["issueKey", "summary", "description", "priority", "labels", "assigneeAccountId", "rimoraProjectId"]);
      const out = {
        issueKey: parseIssueKey(input.issueKey),
        ...(input.summary !== undefined ? { summary: parseText(input.summary, "summary", 2, 255) } : {}),
        ...(input.description !== undefined ? { description: parseText(input.description, "description", 0, 16_000) } : {}),
        ...(input.priority !== undefined ? { priority: parseText(input.priority, "priority", 1, 40) } : {}),
        ...(input.labels !== undefined ? { labels: parseStringArray(input.labels, "labels", 20, 50) } : {}),
        ...(Object.hasOwn(input, "assigneeAccountId")
          ? { assigneeAccountId: input.assigneeAccountId === null ? null : parseText(input.assigneeAccountId, "assigneeAccountId", 1, 128) }
          : {}),
        ...optionalRimoraProject(input.rimoraProjectId),
      };
      if (out.summary === undefined && out.description === undefined && out.priority === undefined
        && out.labels === undefined && !Object.hasOwn(out, "assigneeAccountId")) {
        throw new InvalidToolArgumentError("Provide at least one field to update");
      }
      return out;
    }),
    projectWireSchema: projectIssueWire,
    async execute(args, context) {
      const bot = await requireActiveBot(context.principal.agentId);
      await requireProjectManagerBot(bot, args.rimoraProjectId);
      assertProjectKeyAllowed(projectKeyFromIssueKey(args.issueKey));
      const fields: Record<string, unknown> = {
        ...(args.summary !== undefined ? { summary: args.summary } : {}),
        ...(args.description !== undefined ? { description: formatRichTextForJira(args.description) } : {}),
        ...(args.priority !== undefined ? { priority: { name: args.priority } } : {}),
        ...(args.labels !== undefined ? { labels: args.labels } : {}),
        ...(Object.hasOwn(args, "assigneeAccountId")
          ? { assignee: args.assigneeAccountId === null ? null : { accountId: args.assigneeAccountId } }
          : {}),
      };
      await jiraRequest<unknown>("PUT", `/issue/${enc(args.issueKey)}`, { fields }, dependencies);
      await recordLinkedActivity(args.rimoraProjectId, bot, "jira_issue_updated", `Updated Jira issue ${args.issueKey}.`);
      return { key: args.issueKey, updated: true, browseUrl: issueBrowseUrl(jiraBaseUrl(), args.issueKey) };
    },
  });

  type IssuesTransitionInput = {
    issueKey: string;
    transitionId?: string;
    statusName?: string;
    comment?: string;
    rimoraProjectId?: number;
  };
  const issuesTransition: RegisteredTool<IssuesTransitionInput, { key: string; transitionId: string; statusName: string }> = defineTool({
    name: "jira.issues.transition",
    version: 1,
    description: "Transition a Jira issue to another workflow status by transitionId or target statusName.",
    capability: "jira",
    risk: "write",
    approval: "required",
    timeoutMs: TIMEOUT_MS,
    maxResultBytes: 50_000,
    input: vendorInput<IssuesTransitionInput>({
      issueKey: z.string(),
      transitionId: z.string().min(1).max(32).optional(),
      statusName: z.string().min(1).max(60).optional(),
      comment: z.string().max(4000).optional(),
      rimoraProjectId: z.number().int().min(1).optional(),
    }, (value) => {
      const input = argumentObject(value, ["issueKey", "transitionId", "statusName", "comment", "rimoraProjectId"]);
      const transitionId = input.transitionId === undefined ? undefined : parseText(input.transitionId, "transitionId", 1, 32);
      const statusName = input.statusName === undefined ? undefined : parseText(input.statusName, "statusName", 1, 60);
      if (!transitionId && !statusName) throw new InvalidToolArgumentError("Provide transitionId or statusName");
      return {
        issueKey: parseIssueKey(input.issueKey),
        ...(transitionId ? { transitionId } : {}),
        ...(statusName ? { statusName } : {}),
        ...(input.comment !== undefined ? { comment: parseText(input.comment, "comment", 1, 4_000) } : {}),
        ...optionalRimoraProject(input.rimoraProjectId),
      };
    }),
    projectWireSchema: projectVendorWire,
    async execute(args, context) {
      const bot = await requireActiveBot(context.principal.agentId);
      await requireProjectManagerBot(bot, args.rimoraProjectId);
      assertProjectKeyAllowed(projectKeyFromIssueKey(args.issueKey));
      let transitionId = args.transitionId;
      let resolvedStatus = args.statusName ?? "";
      if (!transitionId) {
        const available = await jiraRequest<{
          transitions?: Array<{ id?: string; name?: string; to?: { name?: string } }>;
        }>("GET", `/issue/${enc(args.issueKey)}/transitions`, undefined, dependencies);
        const wanted = args.statusName!.toLowerCase();
        const match = (available?.transitions ?? []).find(
          (t) => t.name?.toLowerCase() === wanted || t.to?.name?.toLowerCase() === wanted,
        );
        if (!match?.id) {
          throw new ToolExecutionError("validation", `No Jira transition matching "${args.statusName}" is available for ${args.issueKey}.`);
        }
        transitionId = String(match.id);
        resolvedStatus = String(match.to?.name ?? match.name ?? args.statusName);
      }
      await jiraRequest<unknown>("POST", `/issue/${enc(args.issueKey)}/transitions`, {
        transition: { id: transitionId },
        ...(args.comment ? { update: { comment: [{ add: { body: formatRichTextForJira(args.comment) } }] } } : {}),
      }, dependencies);
      await recordLinkedActivity(args.rimoraProjectId, bot, "jira_issue_transitioned", `Transitioned Jira issue ${args.issueKey} -> ${resolvedStatus || transitionId}.`);
      return { key: args.issueKey, transitionId, statusName: resolvedStatus || transitionId };
    },
  });

  type IssuesCommentInput = {
    issueKey: string;
    body: string;
    rimoraProjectId?: number;
  };
  const issuesComment: RegisteredTool<IssuesCommentInput, { id: string; issueKey: string }> = defineTool({
    name: "jira.issues.comment",
    version: 1,
    description: "Post a comment on a Jira issue after explicit operator approval.",
    capability: "jira",
    risk: "write",
    approval: "required",
    timeoutMs: TIMEOUT_MS,
    maxResultBytes: 50_000,
    input: vendorInput<IssuesCommentInput>({
      issueKey: z.string(),
      body: z.string().min(1).max(8000),
      rimoraProjectId: z.number().int().min(1).optional(),
    }, (value) => {
      const input = argumentObject(value, ["issueKey", "body", "rimoraProjectId"]);
      return {
        issueKey: parseIssueKey(input.issueKey),
        body: parseText(input.body, "body", 1, 8_000),
        ...optionalRimoraProject(input.rimoraProjectId),
      };
    }),
    projectWireSchema: projectVendorWire,
    async execute(args, context) {
      const bot = await requireActiveBot(context.principal.agentId);
      await requireProjectManagerBot(bot, args.rimoraProjectId);
      assertProjectKeyAllowed(projectKeyFromIssueKey(args.issueKey));
      const created = await jiraRequest<{ id?: string }>(
        "POST",
        `/issue/${enc(args.issueKey)}/comment`,
        { body: formatRichTextForJira(args.body) },
        dependencies,
      );
      await recordLinkedActivity(args.rimoraProjectId, bot, "jira_comment_added", `Commented on Jira issue ${args.issueKey}.`);
      return { id: String(created?.id ?? ""), issueKey: args.issueKey };
    },
  });

  return [
    eraseRegisteredTool(withJiraAuth(issuesUpdate, { write: true, projectKeyOf: (args) => projectKeyFromIssueKey(args.issueKey), rimoraProjectOf: (args) => args.rimoraProjectId })),
    eraseRegisteredTool(withJiraAuth(issuesTransition, { write: true, projectKeyOf: (args) => projectKeyFromIssueKey(args.issueKey), rimoraProjectOf: (args) => args.rimoraProjectId })),
    eraseRegisteredTool(withJiraAuth(issuesComment, { write: true, projectKeyOf: (args) => projectKeyFromIssueKey(args.issueKey), rimoraProjectOf: (args) => args.rimoraProjectId })),
  ];
}
