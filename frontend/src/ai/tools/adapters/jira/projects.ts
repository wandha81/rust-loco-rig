import "server-only";
import { requireJiraActiveBot as requireActiveBot, requireJiraProjectManagerBot as requireProjectManagerBot, recordJiraLinkedActivity as recordLinkedActivity } from "@/features/tooling";
import { argumentObject, eraseRegisteredTool, InvalidToolArgumentError, type RegisteredTool, type RegisteredToolEntry } from "@/ai/tools/contracts";
import { type HttpEgressDependencies } from "@/features/tooling";
import { defineTool } from "@/ai/tools/define-tool";
import { z } from "zod";
import { vendorInput, projectVendorWire } from "@/ai/tools/adapters/vendor-input";
import {
  TIMEOUT_MS,
  jiraBaseUrl,
  allowedProjects,
  assertProjectKeyAllowed,
  parseProjectKey,
  parseText,
  optionalRimoraProject,
  jiraRequest,
  withJiraAuth,
  enc,
} from "./support";

export function createJiraProjectsTools(dependencies?: HttpEgressDependencies): readonly RegisteredToolEntry[] {
  type ProjectsListInput = { limit: number };
  const projectsList: RegisteredTool<ProjectsListInput, Array<{
    id: string;
    key: string;
    name: string;
    projectTypeKey: string;
  }>> = defineTool({
    name: "jira.projects.list",
    version: 1,
    description: "List accessible Jira projects (filtered by JIRA_ALLOWED_PROJECTS when configured).",
    capability: "jira",
    risk: "read",
    approval: "never",
    timeoutMs: TIMEOUT_MS,
    maxResultBytes: 50_000,
    input: vendorInput<ProjectsListInput>({
      limit: z.number().int().min(1).max(50).optional(),
    }, (value) => {
      const input = argumentObject(value, ["limit"]);
      const limit = input.limit === undefined ? 25 : Number(input.limit);
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) {
        throw new InvalidToolArgumentError("limit must be a whole number from 1 to 50");
      }
      return { limit };
    }),
    projectWireSchema: projectVendorWire,
    async execute(args) {
      const data = await jiraRequest<unknown>("GET", `/project/search?maxResults=${args.limit}`, undefined, dependencies);
      const rawValues = Array.isArray(data)
        ? data
        : Array.isArray((data as { values?: unknown })?.values)
          ? (data as { values: unknown[] }).values
          : [];
      const allowlist = allowedProjects();
      return rawValues
        .map((item) => item as Record<string, unknown>)
        .filter((p) => !allowlist || allowlist.has(String(p.key ?? "").toUpperCase()))
        .slice(0, args.limit)
        .map((p) => ({
          id: String(p.id ?? ""),
          key: String(p.key ?? ""),
          name: String(p.name ?? ""),
          projectTypeKey: String(p.projectTypeKey ?? "software"),
        }));
    },
  });

  type ProjectsGetInput = { projectKey: string };
  const projectsGet: RegisteredTool<ProjectsGetInput, {
    id: string;
    key: string;
    name: string;
    description: string;
    projectTypeKey: string;
    lead: string;
  }> = defineTool({
    name: "jira.projects.get",
    version: 1,
    description: "Read metadata for one Jira project by key.",
    capability: "jira",
    risk: "read",
    approval: "never",
    timeoutMs: TIMEOUT_MS,
    maxResultBytes: 50_000,
    input: vendorInput<ProjectsGetInput>({
      projectKey: z.string(),
    }, (value) => {
      const input = argumentObject(value, ["projectKey"]);
      return { projectKey: parseProjectKey(input.projectKey) };
    }),
    projectWireSchema: projectVendorWire,
    async execute(args) {
      assertProjectKeyAllowed(args.projectKey);
      const p = await jiraRequest<Record<string, unknown>>("GET", `/project/${enc(args.projectKey)}`, undefined, dependencies);
      return {
        id: String(p.id ?? ""),
        key: String(p.key ?? args.projectKey),
        name: String(p.name ?? ""),
        description: typeof p.description === "string" ? p.description.slice(0, 600) : "",
        projectTypeKey: String(p.projectTypeKey ?? "software"),
        lead: String((p.lead as { displayName?: unknown } | undefined)?.displayName ?? ""),
      };
    },
  });

  type ProjectsCreateInput = {
    key: string;
    name: string;
    projectTypeKey: "software" | "service_desk" | "business";
    projectTemplateKey?: string;
    description?: string;
    leadAccountId?: string;
    rimoraProjectId?: number;
  };
  const projectsCreate: RegisteredTool<ProjectsCreateInput, { id: string; key: string; name: string; browseUrl: string }> = defineTool({
    name: "jira.projects.create",
    version: 1,
    description: "Create a Jira project for a RIMORA delivery initiative after explicit operator approval.",
    capability: "jira",
    risk: "write",
    approval: "required",
    timeoutMs: TIMEOUT_MS,
    maxResultBytes: 50_000,
    input: vendorInput<ProjectsCreateInput>({
      key: z.string().describe("Uppercase Jira project key (2–16 chars, e.g. RIMORA)."),
      name: z.string().min(2).max(80),
      projectTypeKey: z.enum(["software", "service_desk", "business"]).optional(),
      projectTemplateKey: z.string().max(120).optional(),
      description: z.string().max(1000).optional(),
      leadAccountId: z.string().max(128).optional(),
      rimoraProjectId: z.number().int().min(1).optional(),
    }, (value) => {
      const input = argumentObject(value, [
        "key", "name", "projectTypeKey", "projectTemplateKey", "description", "leadAccountId", "rimoraProjectId",
      ]);
      const projectTypeKey = input.projectTypeKey === undefined ? "software" : input.projectTypeKey;
      if (projectTypeKey !== "software" && projectTypeKey !== "service_desk" && projectTypeKey !== "business") {
        throw new InvalidToolArgumentError("projectTypeKey must be software, service_desk, or business");
      }
      return {
        key: parseProjectKey(input.key, "key"),
        name: parseText(input.name, "name", 2, 80),
        projectTypeKey,
        ...(input.projectTemplateKey !== undefined ? { projectTemplateKey: parseText(input.projectTemplateKey, "projectTemplateKey", 3, 120) } : {}),
        ...(input.description !== undefined ? { description: parseText(input.description, "description", 0, 1_000) } : {}),
        ...(input.leadAccountId !== undefined ? { leadAccountId: parseText(input.leadAccountId, "leadAccountId", 1, 128) } : {}),
        ...optionalRimoraProject(input.rimoraProjectId),
      };
    }),
    projectWireSchema: projectVendorWire,
    async execute(args, context) {
      const bot = await requireActiveBot(context.principal.agentId);
      await requireProjectManagerBot(bot, args.rimoraProjectId);
      assertProjectKeyAllowed(args.key);
      const created = await jiraRequest<Record<string, unknown>>("POST", "/project", {
        key: args.key,
        name: args.name,
        projectTypeKey: args.projectTypeKey,
        ...(args.projectTemplateKey ? { projectTemplateKey: args.projectTemplateKey } : {}),
        ...(args.description !== undefined ? { description: args.description } : {}),
        ...(args.leadAccountId ? { leadAccountId: args.leadAccountId } : {}),
      }, dependencies);
      const browseUrl = `${jiraBaseUrl()}/projects/${enc(args.key)}`;
      await recordLinkedActivity(args.rimoraProjectId, bot, "jira_project_created", `Created Jira project ${args.key} — ${args.name} (${browseUrl}).`);
      return {
        id: String(created?.id ?? ""),
        key: String(created?.key ?? args.key),
        name: args.name,
        browseUrl,
      };
    },
  });

  return [
    eraseRegisteredTool(withJiraAuth(projectsList)),
    eraseRegisteredTool(withJiraAuth(projectsGet, { projectKeyOf: (args) => args.projectKey })),
    eraseRegisteredTool(withJiraAuth(projectsCreate, { write: true, projectKeyOf: (args) => args.key, rimoraProjectOf: (args) => args.rimoraProjectId })),
  ];
}
