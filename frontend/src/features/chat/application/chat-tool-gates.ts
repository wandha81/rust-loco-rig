import type { ActionResult } from "@/shared/result";

export interface ChatToolGatePorts<Config> {
  /** True only for the owner-CEO of the live workspace; demo mode is not asked. */
  ownerCeoExists(): Promise<boolean>;
  /** The shared validator's own message, or null. */
  validate(input: unknown): string | null;
  /** A store problem, or null when it wrote. */
  save(input: Config): Promise<string | null>;
  /** The normalized config as stored. */
  current(): Promise<Config>;
}

export const CHAT_TOOL_GATE_OWNER_REFUSAL =
  "Only the owner-CEO can change chat tool gate settings; a CEO-ranked non-owner does not qualify.";

/**
 * Which ranks may use which registered tools in chat. Outside demo mode only the owner-CEO may
 * change it; the validator runs after that read and before anything is written. The owner-CEO
 * always retains direct access, so this config is additive.
 */
export async function saveChatToolGates<Config>(
  input: Config,
  demo: boolean,
  ports: ChatToolGatePorts<Config>,
): Promise<ActionResult<Config>> {
  if (!demo && !(await ports.ownerCeoExists())) return { ok: false, error: CHAT_TOOL_GATE_OWNER_REFUSAL };

  const problem = ports.validate(input);
  if (problem) return { ok: false, error: problem };

  const saved = await ports.save(input);
  if (saved) return { ok: false, error: saved };
  return { ok: true, data: await ports.current() };
}
