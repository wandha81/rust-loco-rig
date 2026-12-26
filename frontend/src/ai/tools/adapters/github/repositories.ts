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
  allowedOwners,
  resolveOwner,
  assertOwnerAllowed,
  parseOwner,
  parseRepo,
  parsePositiveInt,
  optionalRimoraProject,
  parseString,
  githubRequest,
  withGitHubAuth,
  enc,
} from "./support";
import { envTrimmed } from "@/platform/config/env";

export function createGitHubRepositoriesTools(dependencies?: HttpEgressDependencies): readonly RegisteredToolEntry[] {
  type ReposListInput = { owner?: string; type: "org" | "user"; limit: number };
  const reposList: RegisteredTool<ReposListInput, Array<{
    fullName: string;
    name: string;
    private: boolean;
    defaultBranch: string;
    htmlUrl: string;
    description: string;
  }>> = defineTool({
    name: "github.repos.list",
    version: 1,
    description: "List GitHub repositories for an organization, user, or the authenticated token.",
    capability: "github",
    risk: "read",
    approval: "never",
    timeoutMs: TIMEOUT_MS,
    maxResultBytes: 50_000,
    input: vendorInput<ReposListInput>({
      owner: z.string().describe("GitHub organization or user login (defaults to GITHUB_DEFAULT_OWNER or authenticated user).").optional(),
      type: z.enum(["org", "user"]).describe("Whether owner is an org (default) or user.").optional(),
      limit: z.number().int().min(1).max(50).optional(),
    }, (value) => {
      const input = argumentObject(value, ["owner", "type", "limit"]);
      const owner = parseOwner(input.owner, true) ?? (envTrimmed("GITHUB_DEFAULT_OWNER") || undefined);
      const type = input.type === undefined ? "org" : input.type;
      if (type !== "org" && type !== "user") throw new InvalidToolArgumentError("type must be org or user");
      const limit = input.limit === undefined ? 20 : Math.min(parsePositiveInt(input.limit, "limit"), 50);
      return { ...(owner ? { owner } : {}), type, limit };
    }),
    projectWireSchema: projectVendorWire,
    async execute(args) {
      if (args.owner) assertOwnerAllowed(args.owner);
      const endpoint = args.owner
        ? args.type === "org"
          ? `/orgs/${enc(args.owner)}/repos?per_page=${args.limit}&sort=updated`
          : `/users/${enc(args.owner)}/repos?per_page=${args.limit}&sort=updated`
        : `/user/repos?per_page=${args.limit}&sort=updated`;
      const rows = await githubRequest<Array<Record<string, unknown>>>("GET", endpoint, undefined, dependencies);
      const list = Array.isArray(rows) ? rows : [];
      const allowlist = allowedOwners();
      return list
        .filter((repo) => {
          if (!allowlist) return true;
          const login = typeof (repo.owner as { login?: unknown } | undefined)?.login === "string"
            ? (repo.owner as { login: string }).login.toLowerCase()
            : "";
          return allowlist.has(login);
        })
        .map((repo) => ({
          fullName: String(repo.full_name ?? ""),
          name: String(repo.name ?? ""),
          private: Boolean(repo.private),
          defaultBranch: String(repo.default_branch ?? "main"),
          htmlUrl: String(repo.html_url ?? ""),
          description: typeof repo.description === "string" ? repo.description.slice(0, 300) : "",
        }));
    },
  });

  type ReposGetInput = { owner: string; repo: string };
  const reposGet: RegisteredTool<ReposGetInput, {
    fullName: string;
    name: string;
    private: boolean;
    defaultBranch: string;
    htmlUrl: string;
    cloneUrl: string;
    description: string;
    openIssuesCount: number;
  }> = defineTool({
    name: "github.repos.get",
    version: 1,
    description: "Inspect metadata for one GitHub repository.",
    capability: "github",
    risk: "read",
    approval: "never",
    timeoutMs: TIMEOUT_MS,
    maxResultBytes: 50_000,
    input: vendorInput<ReposGetInput>({
      owner: z.string().optional(),
      repo: z.string(),
    }, (value) => {
      const input = argumentObject(value, ["owner", "repo"]);
      return { owner: resolveOwner(parseOwner(input.owner, true)), repo: parseRepo(input.repo) };
    }),
    projectWireSchema: projectVendorWire,
    async execute(args) {
      assertOwnerAllowed(args.owner);
      const repo = await githubRequest<Record<string, unknown>>("GET", `/repos/${enc(args.owner)}/${enc(args.repo)}`, undefined, dependencies);
      return {
        fullName: String(repo.full_name ?? `${args.owner}/${args.repo}`),
        name: String(repo.name ?? args.repo),
        private: Boolean(repo.private),
        defaultBranch: String(repo.default_branch ?? "main"),
        htmlUrl: String(repo.html_url ?? ""),
        cloneUrl: String(repo.clone_url ?? ""),
        description: typeof repo.description === "string" ? repo.description.slice(0, 400) : "",
        openIssuesCount: typeof repo.open_issues_count === "number" ? repo.open_issues_count : 0,
      };
    },
  });

  type ReposCreateInput = {
    org: string;
    ownerType: "org" | "user";
    name: string;
    description: string;
    private: boolean;
    autoInit: boolean;
    gitignoreTemplate?: string;
    licenseTemplate?: string;
    rimoraProjectId?: number;
  };
  const reposCreate: RegisteredTool<ReposCreateInput, {
    fullName: string;
    name: string;
    private: boolean;
    defaultBranch: string;
    htmlUrl: string;
    cloneUrl: string;
  }> = defineTool({
    name: "github.repos.create",
    version: 1,
    description: "Create a GitHub repository under an organization (ownerType org) or the authenticated token's own account (ownerType user) after operator approval.",
    capability: "github",
    risk: "write",
    approval: "required",
    timeoutMs: TIMEOUT_MS,
    maxResultBytes: 50_000,
    input: vendorInput<ReposCreateInput>({
      org: z.string().describe("Owner login: the organization (ownerType org) or the account the token belongs to (ownerType user). Defaults to GITHUB_DEFAULT_OWNER.").optional(),
      ownerType: z.enum(["org", "user"]).describe("org (default) posts to /orgs/<org>/repos; user posts to /user/repos and requires the token's login to equal org.").optional(),
      name: z.string().min(1).max(100),
      description: z.string().max(350).optional(),
      private: z.boolean().describe("Default true.").optional(),
      autoInit: z.boolean().describe("Initialize repository with README (default true).").optional(),
      gitignoreTemplate: z.string().max(40).optional(),
      licenseTemplate: z.string().max(40).optional(),
      rimoraProjectId: z.number().int().min(1).describe("Optional RIMORA project ID to link in project activity.").optional(),
    }, (value) => {
      const input = argumentObject(value, [
        "org", "ownerType", "name", "description", "private", "autoInit", "gitignoreTemplate", "licenseTemplate", "rimoraProjectId",
      ]);
      const ownerType = input.ownerType === undefined ? "org" : input.ownerType;
      if (ownerType !== "org" && ownerType !== "user") {
        throw new InvalidToolArgumentError("ownerType must be org or user");
      }
      const org = parseOwner(input.org, true) ?? (envTrimmed("GITHUB_DEFAULT_OWNER") || undefined);
      // The owner is always required: it is what GITHUB_ALLOWED_OWNERS is checked against, and a
      // request that names nobody could create a repository in whichever account the token owns.
      if (!org) {
        throw new InvalidToolArgumentError(
          "org is required (or set GITHUB_DEFAULT_OWNER); use ownerType \"user\" with your account login to create a personal repository",
        );
      }
      const name = parseRepo(input.name);
      const description = input.description === undefined ? "" : parseString(input.description, "description", 0, 350);
      if (input.private !== undefined && typeof input.private !== "boolean") throw new InvalidToolArgumentError("private must be a boolean");
      if (input.autoInit !== undefined && typeof input.autoInit !== "boolean") throw new InvalidToolArgumentError("autoInit must be a boolean");
      const gitignoreTemplate = input.gitignoreTemplate === undefined ? undefined : parseString(input.gitignoreTemplate, "gitignoreTemplate", 1, 40);
      const licenseTemplate = input.licenseTemplate === undefined ? undefined : parseString(input.licenseTemplate, "licenseTemplate", 1, 40);
      return {
        org,
        ownerType,
        name,
        description,
        private: input.private !== false,
        autoInit: input.autoInit !== false,
        ...(gitignoreTemplate ? { gitignoreTemplate } : {}),
        ...(licenseTemplate ? { licenseTemplate } : {}),
        ...optionalRimoraProject(input.rimoraProjectId),
      };
    }),
    projectWireSchema: projectVendorWire,
    async execute(args, context) {
      const bot = await requireActiveBot(context.principal.agentId);
      await requireProjectManagerBot(bot, args.rimoraProjectId);
      assertOwnerAllowed(args.org);
      let endpoint: string;
      if (args.ownerType === "user") {
        // Personal repositories belong to the token's own account. Verify the declared owner is
        // that account so GITHUB_ALLOWED_OWNERS (already checked above) still means something.
        const me = await githubRequest<{ login?: unknown }>("GET", "/user", undefined, dependencies);
        const login = typeof me?.login === "string" ? me.login : "";
        if (!login || login.toLowerCase() !== args.org.toLowerCase()) {
          throw new ToolExecutionError(
            "denied",
            `The GitHub token belongs to "${login || "an unknown account"}", not "${args.org}". GitHub only creates personal repositories in the token's own account.`,
          );
        }
        endpoint = "/user/repos";
      } else {
        // Fail with a precise explanation instead of a bare 404 when the owner is a personal account.
        try {
          await githubRequest<Record<string, unknown>>("GET", `/orgs/${enc(args.org)}`, undefined, dependencies);
        } catch (error) {
          if (error instanceof ToolExecutionError && error.category === "not_found") {
            throw new ToolExecutionError(
              "validation",
              `"${args.org}" is not a GitHub organization the token can access. Use ownerType "user" to create a repository in that personal account.`,
            );
          }
          throw error;
        }
        endpoint = `/orgs/${enc(args.org)}/repos`;
      }
      const created = await githubRequest<Record<string, unknown>>("POST", endpoint, {
        name: args.name,
        description: args.description,
        private: args.private,
        auto_init: args.autoInit,
        ...(args.gitignoreTemplate ? { gitignore_template: args.gitignoreTemplate } : {}),
        ...(args.licenseTemplate ? { license_template: args.licenseTemplate } : {}),
      }, dependencies);
      const fullName = String(created.full_name ?? `${args.org}/${args.name}`);
      const htmlUrl = String(created.html_url ?? "");
      await recordLinkedActivity(args.rimoraProjectId, bot, "github_repo_created", `Created GitHub repository ${fullName}${htmlUrl ? ` (${htmlUrl})` : ""}.`);
      return {
        fullName,
        name: String(created.name ?? args.name),
        private: Boolean(created.private),
        defaultBranch: String(created.default_branch ?? "main"),
        htmlUrl,
        cloneUrl: String(created.clone_url ?? ""),
      };
    },
  });

  return [
    eraseRegisteredTool(withGitHubAuth(reposList, { ownerOf: (args) => args.owner })),
    eraseRegisteredTool(withGitHubAuth(reposGet, { ownerOf: (args) => args.owner })),
    eraseRegisteredTool(withGitHubAuth(reposCreate, { write: true, ownerOf: (args) => args.org, projectOf: (args) => args.rimoraProjectId })),
  ];
}
