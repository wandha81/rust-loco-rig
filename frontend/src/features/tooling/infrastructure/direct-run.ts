import "server-only";
import { randomUUID } from "node:crypto";
import { callProvider } from "@/ai/model/gateway";
import { resolveKey } from "@/platform/ai/request-shaping";
import { buildSystemPrompt } from "@/features/chat";
import { skillsDisclosureEnabled } from "@/features/knowledge";
import { envSnapshot, envValue } from "@/platform/config/env";
import { officeBotAlwaysOn } from "@/features/workspace";
import { getMasterPrompt } from "@/features/chat/server/store-actions";
import { getBotDirective } from "@/features/agents";
import { contextPromptBlock } from "@/features/knowledge";
import { directRunReadRepository } from "@/features/tooling/infrastructure/direct-run-read-model";
import { PROVIDER_LABEL } from "@/shared/model";
import { directToolDTO, type DirectToolDTO } from "@/features/tooling/domain/direct-contract";
import { decide, type ToolPrincipal } from "@/ai/tools/policy";
import { submitDirectToolRequest } from "./orchestrator";
import { listTools } from "@/ai/tools/registry";
import { agentRosterRepository } from "@/features/agents";
import { toolHarnessEnabled } from "@/platform/config/tool-flags";
import {
  ceoToolAllowed,
  isDirectToolPrincipal,
  runDirectToolEngine,
  type DirectRunNarration,
  type DirectRunPort,
  type DirectToolRunInput,
  type DirectToolRunOutcome,
} from "@/features/tooling/application/direct-run-engine";

/**
 * The CEO's direct tool console (office panel → `GET`/`POST /api/tools`).
 *
 * This file is the adapter. The use case (gate, submit, status mapping, result shaping, narration
 * notices) lives in `application/direct-run-engine.ts`. Here: the read model, the prompt, the
 * provider call, the env reads, and the tool list. Every guard the loop has still applies; because
 * the operator chose the tool, the request never enters the `awaiting_approval` queue.
 */

export type { DirectToolRunInput, DirectToolRunOutcome, DirectToolRunStatus } from "@/features/tooling/application/direct-run-engine";
export { ceoToolAllowed } from "@/features/tooling/application/direct-run-engine";

function narrateWith(
  readModel: Awaited<ReturnType<typeof directRunReadRepository.load>>,
) {
  return async (agent: { id: number }, toolName: string, report: string, requestId: string): Promise<DirectRunNarration> => {
    const model = readModel.model;
    if (!model) return { kind: "no-model" };
    if (!resolveKey(model)) return { kind: "no-key", providerLabel: PROVIDER_LABEL[model.provider] };
    const fullAgent = readModel.agents.find((candidate) => candidate.id === agent.id);
    // The engine only narrates for the principal it just read from this same model.
    if (!fullAgent) throw new Error("direct-run principal is missing from the read model");
    const contextBlock = contextPromptBlock({
      shared: readModel.sharedNotes,
      documents: readModel.contexts,
      rank: fullAgent.rank,
    }).slice(0, 7000);
    const systemPrompt = await buildSystemPrompt(
      fullAgent,
      { agents: readModel.agents, skills: readModel.skills, projects: readModel.projects, contexts: readModel.contexts },
      undefined,
      `Run ${toolName} and report the result.`,
      "",
      await getMasterPrompt(),
      contextBlock,
      "",
      await getBotDirective(fullAgent.id),
      null,
      undefined,
      skillsDisclosureEnabled(envSnapshot()),
      officeBotAlwaysOn(envValue("NEXT_PUBLIC_OFFICE_BOT_ALWAYS_ON")),
    );
    try {
      const answer = await callProvider(
        model,
        model.modelId,
        systemPrompt,
        [{ role: "user", content: report }],
        requestId,
        {
          defaultUserAgent: readModel.defaultUserAgent,
          workflow: "tools",
          actorId: fullAgent.id,
          actorName: fullAgent.name,
          promptComponents: {
            systemChars: systemPrompt.length,
            contextChars: contextBlock.length,
            userTurnChars: report.length,
            totalChars: systemPrompt.length + report.length,
          },
        },
      );
      return { kind: "answered", answer, label: model.label };
    } catch {
      return { kind: "failed", label: model.label };
    }
  };
}

/**
 * Run one tool for the CEO and answer about it. Refusals never execute anything and never write a
 * request row. The adapter loads the read model first, then hands the use case a port over it.
 */
export async function runDirectTool(input: DirectToolRunInput): Promise<DirectToolRunOutcome> {
  const readModel = await directRunReadRepository.load(input.agentId);
  const port: DirectRunPort = {
    principalAgent: () => readModel.agents.find((candidate) => candidate.id === input.agentId),
    registeredTool: (toolName, toolVersion) => {
      const found = listTools().find((tool) => tool.name === toolName && tool.version === toolVersion);
      return found ? { name: found.name, capability: found.capability } : undefined;
    },
    submit: (request) =>
      submitDirectToolRequest({
        toolName: request.toolName,
        toolVersion: request.toolVersion,
        arguments: request.arguments,
        // The console is a system surface acting on behalf of the bot the workspace resolved.
        principal: { agentId: request.agentId, source: "system" },
        source: "system",
        idempotencyKey: request.idempotencyKey,
      }),
    narrate: narrateWith(readModel),
  };
  return runDirectToolEngine(port, input, {
    consoleEnabled: () => ceoToolsEnabled(),
    harnessEnabled: () => toolHarnessEnabled(),
    allowlist: () => ceoToolAllowlist(),
    newId: () => randomUUID(),
  });
}

/**
 * The tools this CEO may be offered, as safe DTOs gated on the live harness flags.
 *
 * A caller that is not the owner-CEO is refused outright rather than shown an empty list, so the
 * boundary is the server's answer and not a rendering decision.
 */
export type DirectToolList =
  | { ok: true; tools: DirectToolDTO[]; notice: string | null }
  | { ok: false; error: string };

/**
 * The CEO console's operator allowlist.
 *
 * `CEO_TOOLS_ALLOWLIST` is a comma-separated list of capabilities (`files`) or exact tool names
 * (`files.create`). Unset or blank keeps the full policy-allowed list, matching the console's
 * previous behaviour; a configured list is the only set it may list or run.
 */
export function ceoToolAllowlist(raw: string | undefined = envValue("CEO_TOOLS_ALLOWLIST")): Set<string> | null {
  const entries = (raw ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  return entries.length ? new Set(entries) : null;
}

/** Explicit off switch: only `0` or `false` disables the console; unset keeps it enabled. */
export function ceoToolsEnabled(raw: string | undefined = envValue("CEO_TOOLS_ENABLED")): boolean {
  const value = (raw ?? "").trim().toLowerCase();
  return value !== "0" && value !== "false";
}

export async function directToolsFor(agentId: number): Promise<DirectToolList> {
  const agents = await agentRosterRepository.listRoster();
  const agent = agents.find((candidate) => candidate.id === agentId);
  if (!isDirectToolPrincipal(agent)) {
    return { ok: false, error: "Only the workspace owner-CEO may open the tools console." };
  }
  if (!ceoToolsEnabled()) {
    return { ok: true, tools: [], notice: "The CEO tools console is disabled (CEO_TOOLS_ENABLED)." };
  }
  if (!toolHarnessEnabled()) {
    return { ok: true, tools: [], notice: "The tool harness is off for this workspace (TOOL_HARNESS_ENABLED is not 1)." };
  }
  // The list and the run must agree, so both ask `policy.decide` and the same allowlist rather
  // than reading the flags twice.
  const principal: ToolPrincipal = { agentId: agent.id, source: "system" };
  const allowlist = ceoToolAllowlist();
  const tools = listTools()
    .filter((tool) => decide(tool, principal, {}).allowed && ceoToolAllowed(tool, allowlist))
    .map(directToolDTO);
  return {
    ok: true,
    tools,
    notice: tools.length
      ? null
      : allowlist
        ? "No enabled tool matches CEO_TOOLS_ALLOWLIST."
        : "No tool capability is enabled: turn on TOOL_FILES_ENABLED or TOOL_DATABASE_ENABLED.",
  };
}
