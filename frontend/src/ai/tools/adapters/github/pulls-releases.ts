import "server-only";
import { requireGitHubActiveBot as requireActiveBot, requireGitHubProjectManagerBot as requireProjectManagerBot, recordGitHubLinkedActivity as recordLinkedActivity } from "@/features/tooling";
import {
  argumentObject,
  eraseRegisteredTool,
  InvalidToolArgumentError,
  type RegisteredTool,
  type RegisteredToolEntry,
  type JsonSchema,
} from "@/ai/tools/contracts";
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
  parseRef,
  parsePositiveInt,
  optionalRimoraProject,
  parseString,
  githubRequest,
  withGitHubAuth,
  enc,
} from "./support";

export function createGitHubPullsReleasesTools(dependencies?: HttpEgressDependencies): readonly RegisteredToolEntry[] {
  type PullsListInput = { owner: string; repo: string; state: "open" | "closed" | "all"; limit: number };
  const pullsList: RegisteredTool<PullsListInput, Array<{
    number: number;
    title: string;
    state: string;
    draft: boolean;
    head: string;
    base: string;
    htmlUrl: string;
  }>> = defineTool({
    name: "github.pulls.list",
    version: 1,
    description: "List pull requests in a GitHub repository.",
    capability: "github",
    risk: "read",
    approval: "never",
    timeoutMs: TIMEOUT_MS,
    maxResultBytes: 50_000,
    input: vendorInput<PullsListInput>({
      owner: z.string().optional(),
      repo: z.string(),
      state: z.enum(["open", "closed", "all"]).optional(),
      limit: z.number().int().min(1).max(50).optional(),
    }, (value) => {
      const input = argumentObject(value, ["owner", "repo", "state", "limit"]);
      const state = input.state === undefined ? "open" : input.state;
      if (state !== "open" && state !== "closed" && state !== "all") throw new InvalidToolArgumentError("state must be open, closed, or all");
      const limit = input.limit === undefined ? 20 : Math.min(parsePositiveInt(input.limit, "limit"), 50);
      return { owner: resolveOwner(parseOwner(input.owner, true)), repo: parseRepo(input.repo), state, limit };
    }),
    projectWireSchema: projectVendorWire,
    async execute(args) {
      assertOwnerAllowed(args.owner);
      const rows = await githubRequest<Array<Record<string, unknown>>>(
        "GET",
        `/repos/${enc(args.owner)}/${enc(args.repo)}/pulls?state=${args.state}&per_page=${args.limit}`,
        undefined,
        dependencies,
      );
      return (Array.isArray(rows) ? rows : []).map((pr) => ({
        number: Number(pr.number ?? 0),
        title: String(pr.title ?? ""),
        state: String(pr.state ?? "open"),
        draft: Boolean(pr.draft),
        head: String((pr.head as { ref?: unknown } | undefined)?.ref ?? ""),
        base: String((pr.base as { ref?: unknown } | undefined)?.ref ?? ""),
        htmlUrl: String(pr.html_url ?? ""),
      }));
    },
  });

  type PullsCreateInput = {
    owner: string;
    repo: string;
    title: string;
    head: string;
    base: string;
    body?: string;
    draft: boolean;
    rimoraProjectId?: number;
  };
  const pullsCreate: RegisteredTool<PullsCreateInput, { number: number; title: string; draft: boolean; htmlUrl: string }> = defineTool({
    name: "github.pulls.create",
    version: 1,
    description: "Open a pull request in a GitHub repository after operator approval.",
    capability: "github",
    risk: "write",
    approval: "required",
    timeoutMs: TIMEOUT_MS,
    maxResultBytes: 50_000,
    input: vendorInput<PullsCreateInput>({
      owner: z.string().optional(),
      repo: z.string(),
      title: z.string().min(2).max(256),
      head: z.string(),
      base: z.string(),
      body: z.string().max(16000).optional(),
      draft: z.boolean().optional(),
      rimoraProjectId: z.number().int().min(1).optional(),
    }, (value) => {
      const input = argumentObject(value, ["owner", "repo", "title", "head", "base", "body", "draft", "rimoraProjectId"]);
      if (input.draft !== undefined && typeof input.draft !== "boolean") throw new InvalidToolArgumentError("draft must be a boolean");
      return {
        owner: resolveOwner(parseOwner(input.owner, true)),
        repo: parseRepo(input.repo),
        title: parseString(input.title, "title", 2, 256),
        head: parseRef(input.head, "head"),
        base: parseRef(input.base, "base"),
        ...(input.body !== undefined ? { body: parseString(input.body, "body", 0, 16_000) } : {}),
        draft: input.draft === true,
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
        `/repos/${enc(args.owner)}/${enc(args.repo)}/pulls`,
        {
          title: args.title,
          head: args.head,
          base: args.base,
          ...(args.body !== undefined ? { body: args.body } : {}),
          draft: args.draft,
        },
        dependencies,
      );
      const number = Number(created.number ?? 0);
      const htmlUrl = String(created.html_url ?? "");
      await recordLinkedActivity(args.rimoraProjectId, bot, "github_pr_created", `Opened PR #${number} (${args.head} -> ${args.base}) in ${args.owner}/${args.repo}: ${args.title}`);
      return { number, title: String(created.title ?? args.title), draft: Boolean(created.draft), htmlUrl };
    },
  });

  // The existing ref parser accepts 120 characters; the provider advertises 80.
  function projectReleaseWire(schema: JsonSchema): JsonSchema {
    schema.properties!.tagName.maxLength = 80;
    return projectVendorWire(schema);
  }

  type ReleasesCreateInput = {
    owner: string;
    repo: string;
    tagName: string;
    name: string;
    body?: string;
    targetCommitish?: string;
    draft: boolean;
    prerelease: boolean;
    rimoraProjectId?: number;
  };
  const releasesCreate: RegisteredTool<ReleasesCreateInput, { id: number; tagName: string; name: string; draft: boolean; htmlUrl: string }> = defineTool({
    name: "github.releases.create",
    version: 1,
    description: "Create a GitHub release (draft by default) for a repository milestone after operator approval.",
    capability: "github",
    risk: "write",
    approval: "required",
    timeoutMs: TIMEOUT_MS,
    maxResultBytes: 50_000,
    input: vendorInput<ReleasesCreateInput>({
      owner: z.string().optional(),
      repo: z.string(),
      tagName: z.string().min(1).max(120),
      name: z.string().min(1).max(120),
      body: z.string().max(16000).optional(),
      targetCommitish: z.string().optional(),
      draft: z.boolean().describe("Default true so human reviewers can publish.").optional(),
      prerelease: z.boolean().optional(),
      rimoraProjectId: z.number().int().min(1).optional(),
    }, (value) => {
      const input = argumentObject(value, ["owner", "repo", "tagName", "name", "body", "targetCommitish", "draft", "prerelease", "rimoraProjectId"]);
      if (input.draft !== undefined && typeof input.draft !== "boolean") throw new InvalidToolArgumentError("draft must be a boolean");
      if (input.prerelease !== undefined && typeof input.prerelease !== "boolean") throw new InvalidToolArgumentError("prerelease must be a boolean");
      return {
        owner: resolveOwner(parseOwner(input.owner, true)),
        repo: parseRepo(input.repo),
        tagName: parseRef(input.tagName, "tagName"),
        name: parseString(input.name, "name", 1, 120),
        ...(input.body !== undefined ? { body: parseString(input.body, "body", 0, 16_000) } : {}),
        ...(input.targetCommitish !== undefined ? { targetCommitish: parseRef(input.targetCommitish, "targetCommitish") } : {}),
        draft: input.draft !== false,
        prerelease: input.prerelease === true,
        ...optionalRimoraProject(input.rimoraProjectId),
      };
    }),
    projectWireSchema: projectReleaseWire,
    async execute(args, context) {
      const bot = await requireActiveBot(context.principal.agentId);
      await requireProjectManagerBot(bot, args.rimoraProjectId);
      assertOwnerAllowed(args.owner);
      const created = await githubRequest<Record<string, unknown>>(
        "POST",
        `/repos/${enc(args.owner)}/${enc(args.repo)}/releases`,
        {
          tag_name: args.tagName,
          name: args.name,
          ...(args.body !== undefined ? { body: args.body } : {}),
          ...(args.targetCommitish ? { target_commitish: args.targetCommitish } : {}),
          draft: args.draft,
          prerelease: args.prerelease,
        },
        dependencies,
      );
      const htmlUrl = String(created.html_url ?? "");
      await recordLinkedActivity(args.rimoraProjectId, bot, "github_release_created", `Created GitHub release ${args.tagName} (${args.name}) in ${args.owner}/${args.repo}.`);
      return {
        id: Number(created.id ?? 0),
        tagName: String(created.tag_name ?? args.tagName),
        name: String(created.name ?? args.name),
        draft: Boolean(created.draft),
        htmlUrl,
      };
    },
  });

  return [
    eraseRegisteredTool(withGitHubAuth(pullsList, { ownerOf: (args) => args.owner })),
    eraseRegisteredTool(withGitHubAuth(pullsCreate, { write: true, ownerOf: (args) => args.owner, projectOf: (args) => args.rimoraProjectId })),
    eraseRegisteredTool(withGitHubAuth(releasesCreate, { write: true, ownerOf: (args) => args.owner, projectOf: (args) => args.rimoraProjectId })),
  ];
}
