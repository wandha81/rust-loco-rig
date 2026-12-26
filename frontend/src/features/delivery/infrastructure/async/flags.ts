import "server-only";
import {delegationEnabled} from "@/platform/config/delegation-flags";
import { envIsLiteral } from "@/platform/config/env";

/** Both gates must be exact literals; an unset or malformed value fails closed. */
export function asyncTasksEnabled(): boolean {
  return envIsLiteral("SDLC_ASYNC_TASKS_ENABLED", "true") && delegationEnabled();
}
