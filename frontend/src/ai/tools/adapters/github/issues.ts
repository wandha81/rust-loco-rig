import "server-only";
import { requireGitHubActiveBot as requireActiveBot, requireGitHubProjectManagerBot as requireProjectManagerBot, recordGitHubLinkedActivity as recordLinkedActivity } from "@/features/tooling";
import { argumentObject, eraseRegisteredTool, InvalidToolArgumentError, type RegisteredTool, type RegisteredToolEntry } from "@/ai/tools/contracts";
import { type HttpEgressDependencies } from "@/features/tooling";
import { defineTool } from "@/ai/tools/define-tool";
import { z } from "zod";
import { vendorInput, projectVendorWire } from "@/ai/tools/adapters/vendor-input";
import {
  TIMEOUT_MS,
  resolveOwner,
  assertOwnerAllowed,
  parseOwner,
  parseRepo,
  parsePositiveInt,
  optionalRimoraProject,
  parseString,
  parseStringArray,
  githubRequest,
  withGitHubAuth,
  enc,
} from "./support";

export function createGitHubIssuesTools(dependencies?: HttpEgressDependencies): readonly RegisteredToolEntry[] {
  type IssuesListInput = { owner: string; repo: string; state: "open" | "closed" | "all"; labels?: string; limit: number };
  const issuesList: RegisteredTool<IssuesListInput, Array<{
    number: number;
    title: string;
    state: string;
    labels: string[];
    htmlUrl: string;
  }>> = defineTool({
    name: "github.issues.list",
    version: 1,
    description: "List GitHub issues in a repository.",
    capability: "github",
    risk: "read",
    approval: "never",
    timeoutMs: TIMEOUT_MS,
    maxResultBytes: 50_000,
    input: vendorInput<IssuesListInput>({
      owner: z.string().optional(),
      repo: z.string(),
      state: z.enum(["open", "closed", "all"]).optional(),
      labels: z.string().max(200).optional(),
      limit: z.number().int().min(1).max(50).optional(),
    }, (value) => {
      const input = argumentObject(value, ["owner", "repo", "state", "labels", "limit"]);
      const state = input.state === undefined ? "open" : input.state;
      if (state !== "open" && state !== "closed" && state !== "all") throw new InvalidToolArgumentError("state must be open, closed, or all");
      const labels = input.labels === undefined ? undefined : parseString(input.labels, "labels", 1, 200);
      const limit = input.limit === undefined ? 20 : Math.min(parsePositiveInt(input.limit, "limit"), 50);
      return { owner: resolveOwner(parseOwner(input.owner, true)), repo: parseRepo(input.repo), state, ...(labels ? { labels } : {}), limit };
    }),
    projectWireSchema: projectVendorWire,
    async execute(args) {
      assertOwnerAllowed(args.owner);
      const params = new URLSearchParams({ state: args.state, per_page: String(args.limit) });
      if (args.labels) params.set("labels", args.labels);
      const rows = await githubRequest<Array<Record<string, unknown>>>(
        "GET",
        `/repos/${enc(args.owner)}/${enc(args.repo)}/issues?${params.toString()}`,
        undefined,
        dependencies,
      );
      return (Array.isArray(rows) ? rows : [])
        .filter((item) => !item.pull_request)
        .map((item) => ({
          number: Number(item.number ?? 0),
          title: String(item.title ?? ""),
          state: String(item.state ?? "open"),
          labels: Array.isArray(item.labels)
            ? item.labels.map((l) => (typeof l === "string" ? l : String((l as { name?: unknown }).name ?? ""))).filter(Boolean)
            : [],
          htmlUrl: String(item.html_url ?? ""),
        }));
    },
  });

  type IssuesCreateInput = {
    owner: string;
    repo: string;
    title: string;
    body?: string;
    labels?: string[];
    assignees?: string[];
    rimoraProjectId?: number;
  };
  const issuesCreate: RegisteredTool<IssuesCreateInput, { number: number; title: string; state: string; htmlUrl: string }> = defineTool({
    name: "github.issues.create",
    version: 1,
    description: "Create a GitHub issue (story, task, bug, or change request) in a repository.",
    capability: "github",
    risk: "write",
    approval: "required",
    timeoutMs: TIMEOUT_MS,
    maxResultBytes: 50_000,
    input: vendorInput<IssuesCreateInput>({
      owner: z.string().optional(),
      repo: z.string(),
      title: z.string().min(2).max(256),
      body: z.string().max(16000).optional(),
      labels: z.array(z.string().max(50)).optional(),
      assignees: z.array(z.string().max(40)).optional(),
      rimoraProjectId: z.number().int().min(1).optional(),
    }, (value) => {
      const input = argumentObject(value, ["owner", "repo", "title", "body", "labels", "assignees", "rimoraProjectId"]);
      return {
        owner: resolveOwner(parseOwner(input.owner, true)),
        repo: parseRepo(input.repo),
        title: parseString(input.title, "title", 2, 256),
        ...(input.body !== undefined ? { body: parseString(input.body, "body", 0, 16_000) } : {}),
        ...(input.labels !== undefined ? { labels: parseStringArray(input.labels, "labels", 20, 50) } : {}),
        ...(input.assignees !== undefined ? { assignees: parseStringArray(input.assignees, "assignees", 10, 40) } : {}),
        ...optionalRimoraProject(input.rimoraProjectId),
      };
    }),
    projectWireSchema: projectVendorWire,
    async execute(args, context) {
      const bot = await requireActiveBot(context.principal.agentId);
      await requireProjectManagerBot(bot, args.rimoraProjectId);
      assertOwnerAllowed(args.owner);
      const created = await githubRequest<Record<string, unknown>>(
        "POST",
        `/repos/${enc(args.owner)}/${enc(args.repo)}/issues`,
        {
          title: args.title,
          ...(args.body !== undefined ? { body: args.body } : {}),
          ...(args.labels ? { labels: args.labels } : {}),
          ...(args.assignees ? { assignees: args.assignees } : {}),
        },
        dependencies,
      );
      const number = Number(created.number ?? 0);
      const htmlUrl = String(created.html_url ?? "");
      await recordLinkedActivity(args.rimoraProjectId, bot, "github_issue_created", `Opened GitHub issue #${number} in ${args.owner}/${args.repo}: ${args.title}`);
      return { number, title: String(created.title ?? args.title), state: String(created.state ?? "open"), htmlUrl };
    },
  });

  type IssuesUpdateInput = {
    owner: string;
    repo: string;
    issueNumber: number;
    title?: string;
    body?: string;
    state?: "open" | "closed";
    labels?: string[];
    comment?: string;
    rimoraProjectId?: number;
  };
  const issuesUpdate: RegisteredTool<IssuesUpdateInput, { number: number; state: string; htmlUrl: string; commented: boolean }> = defineTool({
    name: "github.issues.update",
    version: 1,
    description: "Update a GitHub issue's fields, state, labels, or append a comment.",
    capability: "github",
    risk: "write",
    approval: "required",
    timeoutMs: TIMEOUT_MS,
    maxResultBytes: 50_000,
    input: vendorInput<IssuesUpdateInput>({
      owner: z.string().optional(),
      repo: z.string(),
      issueNumber: z.number().int().min(1),
      title: z.string().min(2).max(256).optional(),
      body: z.string().max(16000).optional(),
      state: z.enum(["open", "closed"]).optional(),
      labels: z.array(z.string().max(50)).optional(),
      comment: z.string().min(1).max(8000).optional(),
      rimoraProjectId: z.number().int().min(1).optional(),
    }, (value) => {
      const input = argumentObject(value, ["owner", "repo", "issueNumber", "title", "body", "state", "labels", "comment", "rimoraProjectId"]);
      const out = {
        owner: resolveOwner(parseOwner(input.owner, true)),
        repo: parseRepo(input.repo),
        issueNumber: parsePositiveInt(input.issueNumber, "issueNumber"),
        ...(input.title !== undefined ? { title: parseString(input.title, "title", 2, 256) } : {}),
        ...(input.body !== undefined ? { body: parseString(input.body, "body", 0, 16_000) } : {}),
        ...(input.state !== undefined ? { state: input.state as "open" | "closed" } : {}),
        ...(input.labels !== undefined ? { labels: parseStringArray(input.labels, "labels", 20, 50) } : {}),
        ...(input.comment !== undefined ? { comment: parseString(input.comment, "comment", 1, 8_000) } : {}),
        ...optionalRimoraProject(input.rimoraProjectId),
      };
      if (out.state !== undefined && out.state !== "open" && out.state !== "closed") {
        throw new InvalidToolArgumentError("state must be open or closed");
      }
      if (out.title === undefined && out.body === undefined && out.state === undefined && out.labels === undefined && out.comment === undefined) {
        throw new InvalidToolArgumentError("Provide at least one field to update or a comment");
      }
      return out;
    }),
    projectWireSchema: projectVendorWire,
    async execute(args, context) {
      const bot = await requireActiveBot(context.principal.agentId);
      await requireProjectManagerBot(bot, args.rimoraProjectId);
      assertOwnerAllowed(args.owner);
      let updated: Record<string, unknown> = {};
      if (args.title !== undefined || args.body !== undefined || args.state !== undefined || args.labels !== undefined) {
        updated = await githubRequest<Record<string, unknown>>(
          "PATCH",
          `/repos/${enc(args.owner)}/${enc(args.repo)}/issues/${args.issueNumber}`,
          {
            ...(args.title !== undefined ? { title: args.title } : {}),
            ...(args.body !== undefined ? { body: args.body } : {}),
            ...(args.state !== undefined ? { state: args.state } : {}),
            ...(args.labels !== undefined ? { labels: args.labels } : {}),
          },
          dependencies,
        );
      }
      let commented = false;
      if (args.comment) {
        await githubRequest<Record<string, unknown>>(
          "POST",
          `/repos/${enc(args.owner)}/${enc(args.repo)}/issues/${args.issueNumber}/comments`,
          { body: args.comment },
          dependencies,
        );
        commented = true;
      }
      await recordLinkedActivity(args.rimoraProjectId, bot, "github_issue_updated", `Updated GitHub issue #${args.issueNumber} in ${args.owner}/${args.repo}.`);
      return {
        number: args.issueNumber,
        state: String(updated.state ?? args.state ?? "open"),
        htmlUrl: String(updated.html_url ?? ""),
        commented,
      };
    },
  });

  return [
    eraseRegisteredTool(withGitHubAuth(issuesList, { ownerOf: (args) => args.owner })),
    eraseRegisteredTool(withGitHubAuth(issuesCreate, { write: true, ownerOf: (args) => args.owner, projectOf: (args) => args.rimoraProjectId })),
    eraseRegisteredTool(withGitHubAuth(issuesUpdate, { write: true, ownerOf: (args) => args.owner, projectOf: (args) => args.rimoraProjectId })),
  ];
}
