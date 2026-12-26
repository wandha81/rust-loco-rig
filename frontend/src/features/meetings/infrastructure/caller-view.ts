import "server-only";
import { getActingRole } from "@/features/identity";
import { getStoredOperator } from "@/features/identity";
import { isAuthDisabled } from "@/platform/auth/session-rules";
import { meetingCallerErrorMessage } from "@/features/meetings/infrastructure/caller";
import { meetingCallerNote, resolveMeetingCaller, type MeetingCallerView } from "@/features/meetings/application/caller";
import type { AgentRosterDTO } from "@/features/agents";

/**
 * Resolves the convenor for a page, using the same rule and the same sources as
 * `conveneMeeting` (`src/lib/meeting-caller.ts` over `getActingRole()` + `getStoredOperator()`),
 * so the composer cannot advertise one caller while the server records another.
 *
 * Demo mode (`AUTH_DISABLED=1`, never production) has no authenticated acting view: the
 * acting-role cookie is ignored and the owner-CEO convenes, exactly as before issue #12.
 */
export async function loadMeetingCallerView(workspace: { agents: AgentRosterDTO[] }): Promise<MeetingCallerView> {
  const [stored, actingRole] = await Promise.all([
    getStoredOperator(workspace),
    isAuthDisabled() ? Promise.resolve(null) : getActingRole(),
  ]);
  const resolution = resolveMeetingCaller({ actingRole, agents: workspace.agents, operator: stored.operator });
  if (!resolution.ok) {
    return {
      caller: null,
      source: null,
      note: null,
      error: meetingCallerErrorMessage(resolution.refusal, {
        operation: "convene a meeting",
        operatorState: stored.state,
      }),
    };
  }
  return {
    caller: resolution.caller,
    source: resolution.source,
    note: meetingCallerNote({ source: resolution.source, actingRole, callerName: resolution.caller.name }),
    error: null,
  };
}
