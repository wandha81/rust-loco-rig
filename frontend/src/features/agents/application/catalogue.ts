import type { ModelApiType, ModelDTO, Provider } from "@/shared/model";
import type { ActionFailure, ActionResult } from "@/shared/result";
import type { ModelRequestInput } from "../domain/catalogue";
import { activeModelAssignmentUsers, type ModelAssignmentRecord } from "../domain/model-usage";

// Server-internal. Only the projected ModelDTO (with a numeric selector) may reach the caller.
export type CatalogueModel = Omit<ModelDTO, "keySlotIndex"> & { keySlot: string | null };
export type StoredModel = Omit<CatalogueModel, "provider" | "apiType"> & { provider: string; apiType: string | null };
type Identity = Pick<StoredModel, "id" | "provider" | "baseUrl" | "modelId">;
type Endpoint = Pick<CatalogueModel, "provider" | "baseUrl" | "apiType" | "modelId">;
type Options = Pick<CatalogueModel, "keySlot" | "userAgent" | "headers">;
type RequestChanges = Omit<Endpoint, "provider"> & Options;

export interface CatalogueRepository {
  list(): Promise<StoredModel[]>;
  identities(): Promise<Identity[]>;
  find(id: number): Promise<StoredModel | undefined>;
  insert(model: Omit<CatalogueModel, "id">): Promise<StoredModel>;
  update(id: number, changes: RequestChanges): Promise<void>;
  assignments(id: number): Promise<ModelAssignmentRecord[]>;
  remove(id: number): Promise<void>;
}

export interface RequestPolicy {
  effectiveRoot(provider: Provider, baseUrl: string): string;
  resolve(input: ModelRequestInput, stored: StoredModel): ActionResult<Endpoint>;
  options(input: ModelRequestInput, provider: Provider, stored: StoredModel): Options;
}

const missing = "That model is no longer in the catalogue.";
const duplicate = (): ActionFailure => ({
  ok: false, error: "That model is already in the catalogue for this base URL.", fields: { modelId: "Already added for this base URL." },
});

function exists(rows: Identity[], endpoint: Endpoint, policy: RequestPolicy, exceptId?: number): boolean {
  const { provider, baseUrl, modelId } = endpoint;
  return rows.some(row => row.id !== exceptId && row.provider === provider &&
    policy.effectiveRoot(provider, row.baseUrl) === policy.effectiveRoot(provider, baseUrl) &&
    row.modelId.toLowerCase() === modelId.toLowerCase());
}

export async function addModel(
  input: Omit<CatalogueModel, "id" | "note">, repo: CatalogueRepository, policy: RequestPolicy,
): Promise<ActionResult<CatalogueModel>> {
  if (exists(await repo.list(), input, policy)) return duplicate();
  const row = await repo.insert({ ...input, note: "Added by the CEO" });
  return { ok: true, data: {
    id: row.id, label: row.label, provider: input.provider, baseUrl: row.baseUrl, apiType: row.apiType as ModelApiType | null,
    modelId: row.modelId, note: row.note, keySlot: input.keySlot, headers: input.headers, userAgent: input.userAgent,
  } };
}

export async function saveModelRequest(
  input: ModelRequestInput, repo: CatalogueRepository, policy: RequestPolicy,
): Promise<ActionResult<CatalogueModel>> {
  const existing = await repo.find(input.id);
  if (!existing) return { ok: false, error: missing };
  const target = policy.resolve(input, existing);
  if (!target.ok) return target;
  if (exists(await repo.identities(), target.data, policy, input.id)) return duplicate();
  const { baseUrl, apiType, modelId, provider } = target.data;
  const changes = { baseUrl, apiType, modelId, ...policy.options(input, provider, existing) };
  await repo.update(input.id, changes);
  return { ok: true, data: { id: existing.id, label: existing.label, provider, note: existing.note, ...changes } };
}

/** Active assignments block removal before confirmation. Soft-retired users do not count. */
export async function deleteModel(id: number, confirm: string, repo: CatalogueRepository): Promise<ActionResult> {
  const model = await repo.find(id);
  if (!model) return { ok: false, error: missing };
  const users = activeModelAssignmentUsers(await repo.assignments(model.id), model.id);
  if (users.length) {
    const names = users.slice(0, 6).map(agent => agent.name).join(", ");
    const more = users.length > 6 ? ` and ${users.length - 6} more` : "";
    return {
      ok: false,
      error: `${model.label} is still assigned to ${users.length} ${users.length === 1 ? "bot" : "bots"} (${names}${more}). Reassign them before deleting it.`,
    };
  }
  if (![model.label, model.modelId].some(value => value.toLowerCase() === confirm.toLowerCase())) {
    return { ok: false, error: `Type “${model.label}” to confirm the deletion.`, fields: { confirm: "The name does not match." } };
  }
  await repo.remove(model.id);
  return { ok: true, data: null };
}
