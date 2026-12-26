import "server-only";
import { workspaceBootstrapRepository } from "../infrastructure/bootstrap";

/** Node-server composition entry for the existing, idempotent workspace bootstrap. */
export async function bootstrapWorkspaceAtServerStart(): Promise<void> {
  await workspaceBootstrapRepository.start();
}
