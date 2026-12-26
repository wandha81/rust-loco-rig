import type { ActionResult } from "@/shared/result";
import { MASTER_PROMPT_KEY, REQUEST_OPTIONS_KEY } from "../domain/defaults";

export interface DefaultsRepository {
  prepare(): Promise<void>;
  save(key: typeof MASTER_PROMPT_KEY | typeof REQUEST_OPTIONS_KEY, value: string): Promise<void>;
}

export async function updateMasterPrompt(prompt: string, repo: DefaultsRepository): Promise<ActionResult> {
  await repo.prepare();
  // Slicing can leave a trailing space. Persistence has always trimmed a second time.
  await repo.save(MASTER_PROMPT_KEY, prompt.trim().slice(0, 1600));
  return { ok: true, data: null };
}

export async function saveRequestOptions(defaultUserAgent: string, repo: DefaultsRepository): Promise<ActionResult> {
  await repo.prepare();
  await repo.save(REQUEST_OPTIONS_KEY, JSON.stringify({ defaultUserAgent }));
  return { ok: true, data: null };
}
