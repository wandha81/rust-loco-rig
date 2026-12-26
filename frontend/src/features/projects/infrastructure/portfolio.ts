import "server-only";
import { eq } from "drizzle-orm";
import {db} from "@/platform/db/client";
import { agents, projectActivity, projects } from "@/platform/db/schema/index";
import type { ProjectHistory } from "../application/activity";
import type { PortfolioRepository } from "../application/portfolio";

export const projectHistory: ProjectHistory = {
  async agentName(id) {
    const [row] = await db.select({ name: agents.name }).from(agents).where(eq(agents.id, id)).limit(1);
    return row?.name;
  },
  async append(event) {
    await db.insert(projectActivity).values(event);
  },
};

export const portfolioRepository: PortfolioRepository = {
  async setArchivedAt(id, archivedAt) {
    await db.update(projects).set({ archivedAt }).where(eq(projects.id, id));
  },
  async setStyle(id, managementStyle) {
    await db.update(projects).set({ managementStyle }).where(eq(projects.id, id));
  },
};
