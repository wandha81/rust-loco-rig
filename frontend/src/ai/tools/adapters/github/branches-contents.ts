import "server-only";
import { requireGitHubActiveBot as requireActiveBot, requireGitHubProjectManagerBot as requireProjectManagerBot, recordGitHubLinkedActivity as recordLinkedActivity } from "@/features/tooling";
import { argumentObject, eraseRegisteredTool, InvalidToolArgumentError, type RegisteredTool, type RegisteredToolEntry } from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";
import { type HttpEgressDependencies } from "@/features/tooling";
import { defineTool } from "@/ai/tools/define-tool";
import { z } from "zod";
import { vendorInput, projectVendorWire } from "@/ai/tools/adapters/vendor-input";
import {
  TIMEOUT_MS,
  MAX_FILE_CONTENT_BYTES,
  resolveOwner,
  assertOwnerAllowed,
  parseOwner,
  parseRepo,
  parseRef,
  parseRepoPath,
  optionalRimoraProject,
  parseString,
  githubRequest,
  withGitHubAuth,
  enc,
  encodeRepoPath,
} from "./support";

export function createGitHubBranchesContentsTools(dependencies?: HttpEgressDependencies): readonly RegisteredToolEntry[] {
  type BranchesCreateInput = {
    owner: string;
    repo: string;
    branch: string;
    fromBranch?: string;
    rimoraProjectId?: number;
  };
  const branchesCreate: RegisteredTool<BranchesCreateInput, { ref: string; sha: string; baseBranch: string }> = defineTool({
    name: "github.branches.create",
    version: 1,
    description: "Create a new Git branch in a GitHub repository from the default or specified base branch.",
    capability: "github",
    risk: "write",
    approval: "required",
    timeoutMs: TIMEOUT_MS,
    maxResultBytes: 50_000,
    input: vendorInput<BranchesCreateInput>({
      owner: z.string().optional(),
      repo: z.string(),
      branch: z.string(),
      fromBranch: z.string().optional(),
      rimoraProjectId: z.number().int().min(1).optional(),
    }, (value) => {
      const input = argumentObject(value, ["owner", "repo", "branch", "fromBranch", "rimoraProjectId"]);
      return {
        owner: resolveOwner(parseOwner(input.owner, true)),
        repo: parseRepo(input.repo),
        branch: parseRef(input.branch, "branch"),
        ...(input.fromBranch !== undefined ? { fromBranch: parseRef(input.fromBranch, "fromBranch") } : {}),
        ...optionalRimoraProject(input.rimoraProjectId),
      };
    }),
    projectWireSchema: projectVendorWire,
    async execute(args, context) {
      const bot = await requireActiveBot(context.principal.agentId);
      await requireProjectManagerBot(bot, args.rimoraProjectId);
      assertOwnerAllowed(args.owner);
      let baseBranch = args.fromBranch;
      if (!baseBranch) {
        const repo = await githubRequest<Record<string, unknown>>("GET", `/repos/${enc(args.owner)}/${enc(args.repo)}`, undefined, dependencies);
        baseBranch = String(repo.default_branch ?? "main");
      }
      const refData = await githubRequest<{ object?: { sha?: string } }>(
        "GET",
        `/repos/${enc(args.owner)}/${enc(args.repo)}/git/ref/heads/${encodeRepoPath(baseBranch)}`,
        undefined,
        dependencies,
      );
      const baseSha = refData?.object?.sha;
      if (typeof baseSha !== "string" || !baseSha) {
        throw new ToolExecutionError("not_found", `Base branch "${baseBranch}" could not be resolved.`);
      }
      const created = await githubRequest<{ ref?: string; object?: { sha?: string } }>(
        "POST",
        `/repos/${enc(args.owner)}/${enc(args.repo)}/git/refs`,
        { ref: `refs/heads/${args.branch}`, sha: baseSha },
        dependencies,
      );
      await recordLinkedActivity(args.rimoraProjectId, bot, "github_branch_created", `Created branch ${args.branch} from ${baseBranch} in ${args.owner}/${args.repo}.`);
      return { ref: String(created.ref ?? `refs/heads/${args.branch}`), sha: String(created.object?.sha ?? baseSha), baseBranch };
    },
  });

  type ContentsGetInput = { owner: string; repo: string; path: string; ref?: string };
  const contentsGet: RegisteredTool<ContentsGetInput, {
    type: string;
    path: string;
    sha?: string;
    content?: string;
    entries?: Array<{ name: string; path: string; type: string; sha: string }>;
  }> = defineTool({
    name: "github.contents.get",
    version: 1,
    description: "Read a file or directory listing from a GitHub repository.",
    capability: "github",
    risk: "read",
    approval: "never",
    timeoutMs: TIMEOUT_MS,
    maxResultBytes: 50_000,
    input: vendorInput<ContentsGetInput>({
      owner: z.string().optional(),
      repo: z.string(),
      path: z.string(),
      ref: z.string().optional(),
    }, (value) => {
      const input = argumentObject(value, ["owner", "repo", "path", "ref"]);
      return {
        owner: resolveOwner(parseOwner(input.owner, true)),
        repo: parseRepo(input.repo),
        path: parseRepoPath(input.path),
        ...(input.ref !== undefined ? { ref: parseRef(input.ref, "ref") } : {}),
      };
    }),
    projectWireSchema: projectVendorWire,
    async execute(args) {
      assertOwnerAllowed(args.owner);
      const query = args.ref ? `?ref=${enc(args.ref)}` : "";
      const data = await githubRequest<unknown>(
        "GET",
        `/repos/${enc(args.owner)}/${enc(args.repo)}/contents/${encodeRepoPath(args.path)}${query}`,
        undefined,
        dependencies,
      );
      if (Array.isArray(data)) {
        return {
          type: "dir",
          path: args.path,
          entries: data.slice(0, 50).map((entry) => {
            const item = entry as Record<string, unknown>;
            return {
              name: String(item.name ?? ""),
              path: String(item.path ?? ""),
              type: String(item.type ?? ""),
              sha: String(item.sha ?? ""),
            };
          }),
        };
      }
      const file = (data ?? {}) as Record<string, unknown>;
      const rawContent = typeof file.content === "string" && file.encoding === "base64"
        ? Buffer.from(file.content.replace(/\s+/g, ""), "base64").subarray(0, 32_768).toString("utf8")
        : "";
      return {
        type: String(file.type ?? "file"),
        path: String(file.path ?? args.path),
        sha: typeof file.sha === "string" ? file.sha : undefined,
        content: rawContent,
      };
    },
  });

  type ContentsUpsertInput = {
    owner: string;
    repo: string;
    path: string;
    content: string;
    message: string;
    branch?: string;
    sha?: string;
    rimoraProjectId?: number;
  };
  const contentsUpsert: RegisteredTool<ContentsUpsertInput, { path: string; sha: string; commitSha: string; htmlUrl: string }> = defineTool({
    name: "github.contents.upsert",
    version: 1,
    description: "Create or update a file/project document in a GitHub repository via a commit.",
    capability: "github",
    risk: "write",
    approval: "required",
    timeoutMs: TIMEOUT_MS,
    maxResultBytes: 50_000,
    input: vendorInput<ContentsUpsertInput>({
      owner: z.string().optional(),
      repo: z.string(),
      path: z.string().describe("Relative file path in the repo (e.g. docs/PRD.md)."),
      content: z.string().describe("UTF-8 file content (up to 48 KB)."),
      message: z.string().min(3).max(200).describe("Git commit message."),
      branch: z.string().optional(),
      sha: z.string().describe("Existing blob SHA when updating an existing file.").optional(),
      rimoraProjectId: z.number().int().min(1).optional(),
    }, (value) => {
      const input = argumentObject(value, ["owner", "repo", "path", "content", "message", "branch", "sha", "rimoraProjectId"]);
      if (typeof input.content !== "string" || Buffer.byteLength(input.content, "utf8") > MAX_FILE_CONTENT_BYTES) {
        throw new InvalidToolArgumentError(`content must be UTF-8 text up to ${MAX_FILE_CONTENT_BYTES} bytes`);
      }
      const sha = input.sha === undefined ? undefined : parseString(input.sha, "sha", 7, 64);
      return {
        owner: resolveOwner(parseOwner(input.owner, true)),
        repo: parseRepo(input.repo),
        path: parseRepoPath(input.path),
        content: input.content,
        message: parseString(input.message, "message", 3, 200),
        ...(input.branch !== undefined ? { branch: parseRef(input.branch, "branch") } : {}),
        ...(sha ? { sha } : {}),
        ...optionalRimoraProject(input.rimoraProjectId),
      };
    }),
    projectWireSchema: projectVendorWire,
    async execute(args, context) {
      const bot = await requireActiveBot(context.principal.agentId);
      await requireProjectManagerBot(bot, args.rimoraProjectId);
      assertOwnerAllowed(args.owner);
      const data = await githubRequest<{
        content?: { path?: string; sha?: string; html_url?: string };
        commit?: { sha?: string };
      }>(
        "PUT",
        `/repos/${enc(args.owner)}/${enc(args.repo)}/contents/${encodeRepoPath(args.path)}`,
        {
          message: args.message,
          content: Buffer.from(args.content, "utf8").toString("base64"),
          ...(args.branch ? { branch: args.branch } : {}),
          ...(args.sha ? { sha: args.sha } : {}),
        },
        dependencies,
      );
      const htmlUrl = String(data.content?.html_url ?? "");
      await recordLinkedActivity(args.rimoraProjectId, bot, "github_file_committed", `Committed ${args.path} in ${args.owner}/${args.repo}: ${args.message}`);
      return {
        path: String(data.content?.path ?? args.path),
        sha: String(data.content?.sha ?? ""),
        commitSha: String(data.commit?.sha ?? ""),
        htmlUrl,
      };
    },
  });

  return [
    eraseRegisteredTool(withGitHubAuth(branchesCreate, { write: true, ownerOf: (args) => args.owner, projectOf: (args) => args.rimoraProjectId })),
    eraseRegisteredTool(withGitHubAuth(contentsGet, { ownerOf: (args) => args.owner })),
    eraseRegisteredTool(withGitHubAuth(contentsUpsert, { write: true, ownerOf: (args) => args.owner, projectOf: (args) => args.rimoraProjectId })),
  ];
}
