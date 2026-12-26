import "server-only";
import { requireJiraActiveBot as requireActiveBot, requireJiraProjectManagerBot as requireProjectManagerBot, recordJiraLinkedActivity as recordLinkedActivity } from "@/features/tooling";
import { argumentObject, eraseRegisteredTool, InvalidToolArgumentError, type RegisteredTool, type RegisteredToolEntry } from "@/ai/tools/contracts";
import { type HttpEgressDependencies } from "@/features/tooling";
import { defineTool } from "@/ai/tools/define-tool";
import { z } from "zod";
import { vendorInput, projectVendorWire } from "@/ai/tools/adapters/vendor-input";
import {
  TIMEOUT_MS,
  assertProjectKeyAllowed,
  parseProjectKey,
  parseText,
  parseOptionalDate,
  optionalRimoraProject,
  jiraRequest,
  withJiraAuth,
} from "./support";

export function createJiraVersionsTools(dependencies?: HttpEgressDependencies): readonly RegisteredToolEntry[] {
  type VersionsCreateInput = {
    projectKey: string;
    name: string;
    description?: string;
    startDate?: string;
    releaseDate?: string;
    rimoraProjectId?: number;
  };
  const versionsCreate: RegisteredTool<VersionsCreateInput, { id: string; projectKey: string; name: string }> = defineTool({
    name: "jira.versions.create",
    version: 1,
    description: "Create a Jira release / fix version in a project after explicit operator approval.",
    capability: "jira",
    risk: "write",
    approval: "required",
    timeoutMs: TIMEOUT_MS,
    maxResultBytes: 50_000,
    input: vendorInput<VersionsCreateInput>({
      projectKey: z.string(),
      name: z.string().min(1).max(120),
      description: z.string().max(1000).optional(),
      startDate: z.string().describe("YYYY-MM-DD").optional(),
      releaseDate: z.string().describe("YYYY-MM-DD").optional(),
      rimoraProjectId: z.number().int().min(1).optional(),
    }, (value) => {
      const input = argumentObject(value, ["projectKey", "name", "description", "startDate", "releaseDate", "rimoraProjectId"]);
      const startDate = parseOptionalDate(input.startDate, "startDate");
      const releaseDate = parseOptionalDate(input.releaseDate, "releaseDate");
      if (startDate && releaseDate && releaseDate < startDate) {
        throw new InvalidToolArgumentError("releaseDate cannot be before startDate");
      }
      return {
        projectKey: parseProjectKey(input.projectKey),
        name: parseText(input.name, "name", 1, 120),
        ...(input.description !== undefined ? { description: parseText(input.description, "description", 0, 1_000) } : {}),
        ...(startDate ? { startDate } : {}),
        ...(releaseDate ? { releaseDate } : {}),
        ...optionalRimoraProject(input.rimoraProjectId),
      };
    }),
    projectWireSchema: projectVendorWire,
    async execute(args, context) {
      const bot = await requireActiveBot(context.principal.agentId);
      await requireProjectManagerBot(bot, args.rimoraProjectId);
      assertProjectKeyAllowed(args.projectKey);
      const created = await jiraRequest<{ id?: string; name?: string }>("POST", "/version", {
        project: args.projectKey,
        name: args.name,
        ...(args.description !== undefined ? { description: args.description } : {}),
        ...(args.startDate ? { startDate: args.startDate } : {}),
        ...(args.releaseDate ? { releaseDate: args.releaseDate } : {}),
      }, dependencies);
      await recordLinkedActivity(args.rimoraProjectId, bot, "jira_version_created", `Created Jira release version "${args.name}" in ${args.projectKey}.`);
      return { id: String(created?.id ?? ""), projectKey: args.projectKey, name: String(created?.name ?? args.name) };
    },
  });

  return [
    eraseRegisteredTool(withJiraAuth(versionsCreate, { write: true, projectKeyOf: (args) => args.projectKey, rimoraProjectOf: (args) => args.rimoraProjectId })),
  ];
}
