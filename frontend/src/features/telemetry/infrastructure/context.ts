import { AsyncLocalStorage } from "node:async_hooks";
import { RIMORA_TENANT_ID } from "@/platform/config/observability";

export { RIMORA_TENANT_ID };

/**
 *rimora.tenant_id. The single-workspace deployment uses the one constant
 * tenant (`rimora-workspace`) unless a caller supplies a server-resolved id.
 */
export interface RimoraContext {
  tenantId: string;
  workflowId: string;
  phase?: string;
  node?: string;
  agentId?: number | string;
  threadId?: string;
  delegationRunId?: string;
}

const storage = new AsyncLocalStorage<RimoraContext>();

export function withRimoraContext<T>(context: RimoraContext, fn: () => T): T {
  return storage.run(context, fn);
}

export function getRimoraContext(): RimoraContext | undefined {
  return storage.getStore();
}

