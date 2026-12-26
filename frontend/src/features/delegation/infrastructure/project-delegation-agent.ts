/**
 * Project-delegation agent calls (extracted from
 * `project-delegation.ts`): provider-model loading and one bounded
 * agent model call.
 */
import "server-only";
import { and, asc, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import { db } from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { callProvider, type ChatTurn, type ProviderModel } from "@/ai/model/gateway";
import { type Provider } from "@/shared/model";
import { PROVIDERS } from "@/shared/model";
import { resolveKey } from "@/platform/ai/request-shaping";
import { keySlotIndexFor } from "@/platform/ai/provider-slots";
import type { AgentProfile } from "./project-delegation-plan";

export async function loadProviderModel(agentId: number): Promise<ProviderModel | null> {
  const [row] = await db
    .select({
      provider: s.aiModels.provider,
      modelId: s.aiModels.modelId,
      baseUrl: s.aiModels.baseUrl,
      apiType: s.aiModels.apiType,
      keySlot: s.aiModels.keySlot,
      headers: s.aiModels.headers,
      userAgent: s.aiModels.userAgent,
    })
    .from(s.agents)
    .innerJoin(s.aiModels, eq(s.agents.modelId, s.aiModels.id))
    .where(eq(s.agents.id, agentId))
    .limit(1);
  if (!row || !(PROVIDERS as readonly string[]).includes(row.provider) || !row.modelId.trim()) return null;
  const target: ProviderModel = {
    provider: row.provider as Provider,
    modelId: row.modelId,
    baseUrl: row.baseUrl,
    apiType: row.apiType === "responses" || row.apiType === "chat_completions" ? row.apiType : null,
    keySlot: row.keySlot,
    keySlotIndex: keySlotIndexFor(row.provider as Provider, row.keySlot),
    headers: row.headers,
    userAgent: row.userAgent,
  };
  return resolveKey(target) ? target : null;
}

export async function callAgent(input: {
  agent: AgentProfile | null;
  system: string;
  user: string;
  runId: string;
  defaultUserAgent: string;
}): Promise<string | null> {
  if (!input.agent) return null;
  const model = await loadProviderModel(input.agent.id);
  if (!model) return null;
  try {
    const turns: ChatTurn[] = [{ role: "user", content: input.user }];
    return await callProvider(model, model.modelId, input.system, turns, `delegation-${input.runId}`, {
      workflow: "sdlc_report",
      actorId: input.agent.id,
      actorName: input.agent.name,
      defaultUserAgent: input.defaultUserAgent,
      // Observational telemetry correlation only: the cockpit's trace tree groups these calls.
      correlation: { delegationRunId: input.runId },
    });
  } catch {
    return null;
  }
}
