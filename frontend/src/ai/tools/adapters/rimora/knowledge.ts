import "server-only";
import { defineTool } from "@/ai/tools/define-tool";
import { rimoraContextsCreateInput, rimoraContextsUpdateInput, rimoraSharedContextUpdateInput, projectRimoraContextRequiredWire, projectRimoraContextUpdateWire, projectRimoraSharedContextWire, type ContextCreateInput, type ContextUpdateInput, type SharedContextUpdateInput } from "@/ai/tools/adapters/rimora/context-write-input";
import { rimoraIdInput, projectRimoraIdWire } from "@/ai/tools/adapters/rimora/delivery-input";
import { rimoraSkillsCreateInput, rimoraSkillsUpdateInput, rimoraSkillsActivateInput, projectRimoraSkillRequiredWire, projectRimoraSkillUpdateWire, type SkillCreateInput, type SkillUpdateInput } from "@/ai/tools/adapters/rimora/skill-input";
import { rimoraContextsListInput, rimoraSkillsListInput, projectRimoraKnowledgeListWire } from "@/ai/tools/adapters/rimora/knowledge-list-input";
import { requireRimoraRanks as requireRanks, isRimoraManagementRank, isRimoraHigherManagementRank } from "@/features/tooling";
import { RANK_META, type Rank } from "@/shared/rank";;
import { eraseRegisteredTool, type RegisteredTool, type RegisteredToolEntry, type ToolExecutionContext } from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";
import { withAuthorization } from "./authorization";

const MANAGEMENT_RANKS: Pick<ReadonlySet<Rank>, "has"> = { has: isRimoraManagementRank };
const HIGHER_MGMT_RANKS: Pick<ReadonlySet<Rank>, "has"> = { has: isRimoraHigherManagementRank };

/**
 * Knowledge owns the context operations, bound by the orchestrator into the
 * execution context (WP3 slice 3f) — this adapter must not import feature
 * infrastructure. Fail closed when unbound.
 */
function contextServices(context: ToolExecutionContext) {
  const services = context.services?.contexts;
  if (!services) {
    throw new ToolExecutionError("internal", "Context operations are unavailable in this execution context.");
  }
  return services;
}

/* ==========================================================================
 * B. Contexts & Shared Context
 * ========================================================================== */

const rimoraContextsList: RegisteredTool<{ limit: number; offset: number }, {
  sharedContext: { notes: string; includeProjects: boolean; includeActivity: boolean; includeMeetings: boolean; updatedAt: string | null };
  documents: Array<{ id: number; title: string; audience: string; authorName: string; body: string; updatedAt: string }>;
}> = defineTool({
  name: "rimora.contexts.list",
  version: 1,
  description: "List shared context settings and rank-scoped context documents visible to the requesting bot.",
  capability: "rimora",
  risk: "read",
  approval: "never",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: rimoraContextsListInput,
  projectWireSchema: projectRimoraKnowledgeListWire,
  async execute(args, context) {
    return await contextServices(context).list(args, context.principal);
  },
});

const rimoraContextsCreate: RegisteredTool<ContextCreateInput, { id: number; title: string; audience: Rank }> = defineTool({
  name: "rimora.contexts.create",
  version: 1,
  description: "Create a rank-scoped Markdown context document after operator approval.",
  capability: "rimora",
  risk: "write",
  approval: "required",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: rimoraContextsCreateInput,
  projectWireSchema: projectRimoraContextRequiredWire,
  async execute(args, context) {
    return await contextServices(context).create(args, context.principal);
  },
});

const rimoraContextsUpdate: RegisteredTool<ContextUpdateInput, { id: number; title: string; audience: Rank }> = defineTool({
  name: "rimora.contexts.update",
  version: 1,
  description: "Update an existing rank-scoped Markdown context document after operator approval.",
  capability: "rimora",
  risk: "write",
  approval: "required",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: rimoraContextsUpdateInput,
  projectWireSchema: projectRimoraContextUpdateWire,
  async execute(args, context) {
    return await contextServices(context).update(args, context.principal);
  },
});

const rimoraContextsDelete: RegisteredTool<{ id: number }, { id: number; deleted: true }> = defineTool({
  name: "rimora.contexts.delete",
  version: 1,
  description: "Remove a rank-scoped context document after explicit operator approval.",
  capability: "rimora",
  risk: "destructive",
  approval: "required",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: rimoraIdInput,
  projectWireSchema: projectRimoraIdWire,
  async execute(args, context) {
    return await contextServices(context).delete(args, context.principal);
  },
});

const rimoraSharedContextUpdate: RegisteredTool<SharedContextUpdateInput, {
  notesLength: number;
  includeProjects: boolean;
  includeActivity: boolean;
  includeMeetings: boolean;
  updatedAt: string;
}> = defineTool({
  name: "rimora.shared_context.update",
  version: 1,
  description: "Update the workspace-wide shared context standing notes and live section toggles.",
  capability: "rimora",
  risk: "write",
  approval: "required",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: rimoraSharedContextUpdateInput,
  projectWireSchema: projectRimoraSharedContextWire,
  async execute(args, context) {
    return await contextServices(context).updateShared(args, context.principal);
  },
});

/**
 * Knowledge owns the skill catalogue operations, bound by the orchestrator
 * into the execution context (WP3 slice 3g) — this adapter must not import
 * feature infrastructure. Fail closed when unbound.
 */
function skillServices(context: ToolExecutionContext) {
  const services = context.services?.skills;
  if (!services) {
    throw new ToolExecutionError("internal", "Skill operations are unavailable in this execution context.");
  }
  return services;
}

/* ==========================================================================
 * C. Skills Catalogue
 * ========================================================================== */

const rimoraSkillsList: RegisteredTool<{ limit: number; offset: number }, Array<{
  id: number;
  name: string;
  category: string;
  definition: string;
  slug: string | null;
  agentCount: number;
}>> = defineTool({
  name: "rimora.skills.list",
  version: 1,
  description: "List skills in the RIMORA catalogue with definitions and assignment counts.",
  capability: "rimora",
  risk: "read",
  approval: "never",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: rimoraSkillsListInput,
  projectWireSchema: projectRimoraKnowledgeListWire,
  async execute(args, context) {
    return await skillServices(context).list(args);
  },
});

const rimoraSkillsCreate: RegisteredTool<SkillCreateInput, { id: number; name: string; category: string; definition: string }> = defineTool({
  name: "rimora.skills.create",
  version: 1,
  description: "Add a new skill to the RIMORA catalogue after operator approval.",
  capability: "rimora",
  risk: "write",
  approval: "required",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: rimoraSkillsCreateInput,
  projectWireSchema: projectRimoraSkillRequiredWire,
  async execute(args, context) {
    return await skillServices(context).create(args, context.principal);
  },
});

const rimoraSkillsUpdate: RegisteredTool<SkillUpdateInput, { id: number; name: string; category: string; definition: string }> = defineTool({
  name: "rimora.skills.update",
  version: 1,
  description: "Update an existing RIMORA skill definition, category, or name after operator approval.",
  capability: "rimora",
  risk: "write",
  approval: "required",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: rimoraSkillsUpdateInput,
  projectWireSchema: projectRimoraSkillUpdateWire,
  async execute(args, context) {
    return await skillServices(context).update(args, context.principal);
  },
});

const rimoraSkillsDelete: RegisteredTool<{ id: number }, { id: number; deleted: true }> = defineTool({
  name: "rimora.skills.delete",
  version: 1,
  description: "Delete a skill and its bot assignments after explicit operator approval.",
  capability: "rimora",
  risk: "destructive",
  approval: "required",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: rimoraIdInput,
  projectWireSchema: projectRimoraIdWire,
  async execute(args, context) {
    return await skillServices(context).delete(args, context.principal);
  },
});

/**
 * Tier-2 progressive disclosure (AgentSkills): a read-only, statically registered activation
 * tool. It returns the SKILL.md body of one skill the calling bot is assigned and allowed to
 * read, plus a listing of bundled resources — no eager resource content. The slug argument is
 * validated against the live assignment/audience rows, never against caller-supplied authority;
 * a body is never returned for a skill outside the bot's rank gate. Skill metadata
 * (`allowed-tools`, spec metadata) is advisory data and never widens any tool surface.
 */
const rimoraSkillsActivate: RegisteredTool<{ slug: string }, {
  slug: string;
  name: string;
  description: string;
  category: string;
  playbookMarkdown: string;
  resources: Array<{ path: string; kind: string; byteLength: number }>;
}> = defineTool({
  name: "rimora.skills.activate",
  version: 1,
  description: "Activate one assigned skill by slug and receive its SKILL.md playbook plus the names of its bundled reference files. Read-only.",
  capability: "rimora",
  risk: "read",
  approval: "never",
  timeoutMs: 5_000,
  maxResultBytes: 120_000,
  input: rimoraSkillsActivateInput,
  projectWireSchema: projectRimoraSkillRequiredWire,
  async execute(args, context) {
    return await skillServices(context).activate(args, context.principal);
  },
});

export const RIMORA_KNOWLEDGE_TOOLS: readonly RegisteredToolEntry[] = [
  eraseRegisteredTool(withAuthorization(rimoraContextsList)),
  eraseRegisteredTool(withAuthorization(rimoraContextsCreate, {
    precheck: (agent) => requireRanks(agent, MANAGEMENT_RANKS, "Only management and leadership bots may publish context documents."),
    check: async (args, agent) => {
      if (RANK_META[args.audience].level < RANK_META[agent.rank].level) {
        throw new ToolExecutionError("denied", "A bot cannot publish a context document restricted exclusively above its own rank.");
      }
    },
  })),
  eraseRegisteredTool(withAuthorization(rimoraContextsUpdate, {
    precheck: (agent) => requireRanks(agent, MANAGEMENT_RANKS, "Only management and leadership bots may update context documents."),
  })),
  eraseRegisteredTool(withAuthorization(rimoraContextsDelete, {
    precheck: (agent) => requireRanks(agent, HIGHER_MGMT_RANKS, "Only higher management (GM and above) may delete context documents."),
  })),
  eraseRegisteredTool(withAuthorization(rimoraSharedContextUpdate, {
    precheck: (agent) => requireRanks(agent, new Set<Rank>(["ceo", "cfo", "cto", "coo", "director"]), "Only C-suite or Director bots may update the shared workspace context."),
  })),
  eraseRegisteredTool(withAuthorization(rimoraSkillsList)),
  eraseRegisteredTool(withAuthorization(rimoraSkillsCreate, {
    precheck: (agent) => requireRanks(agent, MANAGEMENT_RANKS, "Only management and leadership bots may create skills."),
  })),
  eraseRegisteredTool(withAuthorization(rimoraSkillsUpdate, {
    precheck: (agent) => requireRanks(agent, MANAGEMENT_RANKS, "Only management and leadership bots may update skills."),
  })),
  eraseRegisteredTool(withAuthorization(rimoraSkillsDelete, {
    precheck: (agent) => requireRanks(agent, HIGHER_MGMT_RANKS, "Only higher management (GM and above) may remove skills."),
  })),
  eraseRegisteredTool(withAuthorization(rimoraSkillsActivate)),
];
