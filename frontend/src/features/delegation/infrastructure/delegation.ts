import "server-only";
import {
  getProjectDelegation,
  processProjectDelegationRun,
  projectDelegationEnabled,
  resumeProjectDelegation,
} from "./project-delegation";

// The durable pipeline already exists; these adapters only narrow what the use cases need.
export const delegationRepository = {
  async process(runId: string, workerId: string) {
    const result = await processProjectDelegationRun(runId, workerId);
    return { claimed: result.claimed, completed: result.completed, code: result.code };
  },
  load: (runId: string) => getProjectDelegation(runId),
  resume: (input: { runId: string; decision: "approved" | "rejected"; note?: string }) => resumeProjectDelegation(input),
};

export const delegationFlag = projectDelegationEnabled;
