import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { agents, aiModels } from "@/platform/db/schema/index";
import type { CatalogueRepository } from "../application/catalogue";

export const catalogueRepository: CatalogueRepository = {
  async list() {
    return db.select().from(aiModels);
  },
  async identities() {
    return db.select({ id: aiModels.id, provider: aiModels.provider, baseUrl: aiModels.baseUrl, modelId: aiModels.modelId })
      .from(aiModels);
  },
  async find(id) {
    const [model] = await db.select().from(aiModels).where(eq(aiModels.id, id)).limit(1);
    return model;
  },
  async insert(model) {
    const [row] = await db.insert(aiModels).values(model).returning();
    return row;
  },
  async update(id, changes) {
    await db.update(aiModels).set(changes).where(eq(aiModels.id, id));
  },
  async assignments(id) {
    return db.select({ id: agents.id, name: agents.name, modelId: agents.modelId, isRetired: agents.isRetired })
      .from(agents).where(eq(agents.modelId, id));
  },
  async remove(id) {
    await db.delete(aiModels).where(eq(aiModels.id, id));
  },
};
