import "server-only";
import { withAuthorization } from "@/ai/tools/adapters/rimora/authorization";
import { rimoraAgentsCreateInput, rimoraAgentsUpdateInput, projectAgentWire } from "@/ai/tools/adapters/rimora/agent-write-input";
import { rimoraIdInput, projectRimoraIdWire } from "@/ai/tools/adapters/rimora/delivery-input";
import { rimoraConfigGetInput, rimoraConfigUpdateInput, projectConfigWire } from "@/ai/tools/adapters/rimora/config-input";
import { defineTool } from "@/ai/tools/define-tool";
import { rimoraAgentsListInput } from "@/ai/tools/adapters/rimora/agent-list-input";
import { projectRimoraKnowledgeListWire } from "@/ai/tools/adapters/rimora/knowledge-list-input";
import { isRimoraCSuiteRank } from "@/features/tooling";
import type { AgentCreateInput, AgentUpdateInput } from "@/features/agents";
import type { ConfigUpdateInput } from "@/features/workspace";
import { requireRimoraRanks as requireRanks } from "@/features/tooling";
import type { DepartmentDTO } from "@/features/workspace";
import { Rank } from "@/shared/rank";;
import { eraseRegisteredTool, type RegisteredTool, type RegisteredToolEntry, type ToolExecutionContext } from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";

const C_SUITE_RANKS: Pick<ReadonlySet<Rank>, "has"> = { has: isRimoraCSuiteRank };

/**
 * Workspace owns the configuration operations, bound by the orchestrator
 * into the execution context (WP3 slice 3i) — this adapter must not import
 * feature infrastructure. Fail closed when unbound.
 */
function configServices(context: ToolExecutionContext) {
  const services = context.services?.config;
  if (!services) {
    throw new ToolExecutionError("internal", "Config operations are unavailable in this execution context.");
  }
  return services;
}

/* ==========================================================================
 * D. Agents (Roster) & Directives
 * ========================================================================== */

/**
 * Agents owns the roster operations, bound by the orchestrator into the
 * execution context (WP3 slice 3h) — this adapter must not import feature
 * infrastructure. Fail closed when unbound.
 */
function agentServices(context: ToolExecutionContext) {
  const services = context.services?.agents;
  if (!services) {
    throw new ToolExecutionError("internal", "Agent operations are unavailable in this execution context.");
  }
  return services;
}

const rimoraAgentsList: RegisteredTool<{ department?: string; limit: number; offset: number }, Array<{
  id: number;
  name: string;
  title: string;
  tier: string;
  rank: string;
  department: string;
  room: string;
  isOwner: boolean;
  skillIds: number[];
}>> = defineTool({
  name: "rimora.agents.list",
  version: 1,
  description: "List active RIMORA bots with safe public profile fields and assigned skill IDs.",
  capability: "rimora",
  risk: "read",
  approval: "never",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: rimoraAgentsListInput,
  projectWireSchema: projectRimoraKnowledgeListWire,
  async execute(args, context) {
    return await agentServices(context).list(args);
  },
});

const rimoraAgentsCreate: RegisteredTool<AgentCreateInput, { id: number; name: string; rank: Rank; room: string }> = defineTool({
  name: "rimora.agents.create",
  version: 1,
  description: "Add a new AI bot to the RIMORA roster in an available workstation after operator approval.",
  capability: "rimora",
  risk: "write",
  approval: "required",
  timeoutMs: 8_000,
  maxResultBytes: 50_000,
  input: rimoraAgentsCreateInput,
  projectWireSchema: projectAgentWire,
  async execute(args, context) {
    return await agentServices(context).create(args, context.principal);
  },
});

const rimoraAgentsUpdate: RegisteredTool<AgentUpdateInput, { id: number; name: string; rank: string }> = defineTool({
  name: "rimora.agents.update",
  version: 1,
  description: "Update an active RIMORA bot's profile, rank, skills, persona, or standing directive.",
  capability: "rimora",
  risk: "write",
  approval: "required",
  timeoutMs: 8_000,
  maxResultBytes: 50_000,
  input: rimoraAgentsUpdateInput,
  projectWireSchema: projectAgentWire,
  async execute(args, context) {
    return await agentServices(context).update(args, context.principal);
  },
});

const rimoraAgentsRemove: RegisteredTool<{ id: number }, { id: number; retired: true }> = defineTool({
  name: "rimora.agents.remove",
  version: 1,
  description: "Soft-retire an active RIMORA bot while preserving its historical records.",
  capability: "rimora",
  risk: "destructive",
  approval: "required",
  timeoutMs: 8_000,
  maxResultBytes: 50_000,
  input: rimoraIdInput,
  projectWireSchema: projectRimoraIdWire,
  async execute(args, context) {
    return await agentServices(context).remove(args, context.principal);
  },
});

/* ==========================================================================
 * E. Workspace Configuration (Non-Secret)
 * ========================================================================== */

const rimoraConfigGet: RegisteredTool<Record<string, never>, {
  masterPrompt: string;
  projectPolicy: { maxProjectsPerStaff: number };
  departments: DepartmentDTO[];
  defaultUserAgent: string;
  dressCodeDays: Array<{ date: string; label: string; style: string }>;
}> = defineTool({
  name: "rimora.config.get",
  version: 2,
  description: "Read non-secret RIMORA workspace configuration (master prompt, project policy, departments, UA, dress code).",
  capability: "rimora",
  risk: "read",
  approval: "never",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: rimoraConfigGetInput,
  projectWireSchema: projectConfigWire,
  async execute(args, context) {
    return await configServices(context).get();
  },
});

const rimoraConfigUpdate: RegisteredTool<ConfigUpdateInput, { updatedKeys: string[] }> = defineTool({
  name: "rimora.config.update",
  version: 2,
  description: "Update validated non-secret RIMORA workspace configuration (departments, master prompt, project policy, UA, dress code) after explicit operator approval.",
  capability: "rimora",
  risk: "write",
  approval: "required",
  timeoutMs: 8_000,
  maxResultBytes: 50_000,
  input: rimoraConfigUpdateInput,
  projectWireSchema: projectConfigWire,
  async execute(args, context) {
    return await configServices(context).update(args, context.principal);
  },
});

export const RIMORA_ROSTER_TOOLS: readonly RegisteredToolEntry[] = [
  eraseRegisteredTool(withAuthorization(rimoraAgentsList)),
  eraseRegisteredTool(withAuthorization(rimoraAgentsCreate, {
    precheck: (agent) => requireRanks(agent, new Set<Rank>(["ceo", "cfo", "cto", "coo", "director"]), "Only C-suite or Director bots may add new roster bots."),
  })),
  eraseRegisteredTool(withAuthorization(rimoraAgentsUpdate, {
    precheck: (agent) => requireRanks(agent, new Set<Rank>(["ceo", "cfo", "cto", "coo", "director"]), "Only C-suite or Director bots may update roster profiles."),
  })),
  eraseRegisteredTool(withAuthorization(rimoraAgentsRemove, {
    precheck: (agent) => requireRanks(agent, C_SUITE_RANKS, "Only C-suite bots may retire a roster bot."),
  })),
  eraseRegisteredTool(withAuthorization(rimoraConfigGet)),
  eraseRegisteredTool(withAuthorization(rimoraConfigUpdate, {
    precheck: (agent) => requireRanks(agent, C_SUITE_RANKS, "Only C-suite bots may modify workspace configuration."),
  })),
];
