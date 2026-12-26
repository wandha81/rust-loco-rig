import type { ActionResult } from "@/shared/result";

/**
 * The simulated viewpoint is persisted, then the page is revalidated. Access and validation
 * belong to the caller; this use case only records the chosen lens.
 */
export interface FinanceViewPreference {
  save(view: string): Promise<void>;
}

export async function switchFinanceView<T extends string>(
  view: T,
  preference: FinanceViewPreference,
): Promise<ActionResult<{ view: T }>> {
  await preference.save(view);
  return { ok: true, data: { view } };
}
