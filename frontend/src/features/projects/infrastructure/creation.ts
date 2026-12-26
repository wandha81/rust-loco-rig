import "server-only";
import {db} from "@/platform/db/client";
import { projectActivity, projectPhases, projects } from "@/platform/db/schema/index";
import { defaultDelegationWorkflowSlugFor } from "@/features/workflows";
import { getWorkflow, getWorkflowBySlug } from "@/features/workflows/server/definition-actions";
import type { ProjectCreationRepository } from "../application/creation";

export const creationRepository: ProjectCreationRepository = {
  workflow: getWorkflow,
  defaultWorkflow: (priorityLevel) => getWorkflowBySlug(defaultDelegationWorkflowSlugFor(priorityLevel)),
  transaction(open) {
    return db.transaction(async (tx) => open({
      async project(input) {
        const [row] = await tx.insert(projects).values(input).returning({ id: projects.id });
        return row.id;
      },
      async phases(rows) {
        await tx.insert(projectPhases).values(rows);
      },
      async created({ projectId, actorId, actorName, detail }) {
        await tx.insert(projectActivity).values({ projectId, actorId, actorName, action: "created", detail });
      },
    }));
  },
};
