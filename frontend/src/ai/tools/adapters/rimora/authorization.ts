import "server-only";
import { requireRimoraActiveAgent as requireActiveAgent, type RimoraAuthorizedAgent as AuthorizedAgent } from "@/features/tooling";
import type { RegisteredTool, ToolAuthorizationPrincipal } from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";

export function withAuthorization<Args, Result>(
  tool: RegisteredTool<Args, Result>,
  options: {
    precheck?: (agent: AuthorizedAgent) => void;
    check?: (args: Args, agent: AuthorizedAgent, principal: ToolAuthorizationPrincipal) => Promise<void>;
  } = {},
): RegisteredTool<Args, Result> {
  return {
    ...tool,
    async authorize(rawArgs, principal) {
      try {
        const agent = await requireActiveAgent(principal.agentId);
        options.precheck?.(agent);
        if (rawArgs !== undefined && options.check) {
          await options.check(tool.parseInput(rawArgs), agent, principal);
        }
        return { ok: true };
      } catch (error) {
        return {
          ok: false,
          reason: error instanceof ToolExecutionError
            ? error.message
            : "The requesting bot is not allowed to run this RIMORA tool.",
        };
      }
    },
  };
}
