import "server-only";
import { asc, inArray } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { ensureSeed } from "@/features/workspace/server/seed-actions";
import { aiModels } from "@/platform/db/schema/index";
import { agentRosterRepository } from "@/features/agents";
import type { ModelDTO, Provider } from "@/shared/model";
import type { RequestOptionsDTO } from "@/features/agents";
import type { AgentRosterDTO } from "@/features/agents";
import { normalizeHeaders } from "@/platform/ai/request-shaping";
import { keySlotIndexFor } from "@/platform/ai/provider-slots";
import { getRequestOptions } from "@/features/agents/server/request-actions";

const PROVIDERS: Provider[] = ["openai", "anthropic", "google", "opencode", "opencode_payg"];

export interface MeetingWorkerReadModel {
  agents: AgentRosterDTO[];
  models: ModelDTO[];
  requestOptions: Pick<RequestOptionsDTO, "defaultUserAgent">;
}

/** Reads only the active roster, models assigned to that roster, and the shared User-Agent setting. */
export const meetingWorkerReadRepository = {
  async load(): Promise<MeetingWorkerReadModel> {
    await ensureSeed();
    const [agents, requestOptions] = await Promise.all([
      agentRosterRepository.listRoster() as Promise<AgentRosterDTO[]>,
      getRequestOptions(),
    ]);
    const modelIds = [...new Set(agents.flatMap((agent) => agent.modelId === null ? [] : [agent.modelId]))];
    const modelRows = modelIds.length
      ? await db.select().from(aiModels).where(inArray(aiModels.id, modelIds)).orderBy(asc(aiModels.id))
      : [];
    const models: ModelDTO[] = modelRows.map((row) => {
      const provider = PROVIDERS.includes(row.provider as Provider) ? row.provider as Provider : "openai";
      return {
        id: row.id,
        label: row.label,
        provider,
        baseUrl: row.baseUrl,
        apiType: row.apiType === "responses" || row.apiType === "chat_completions" ? row.apiType : null,
        modelId: row.modelId,
        note: row.note,
        keySlotIndex: keySlotIndexFor(provider, row.keySlot),
        headers: normalizeHeaders(row.headers),
        userAgent: row.userAgent,
      };
    });
    return { agents, models, requestOptions: { defaultUserAgent: requestOptions.defaultUserAgent } };
  },
};
