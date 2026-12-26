import "server-only";
import { diagramRepository } from "../infrastructure/diagrams";

export const diagramDeps = {
  validate: diagramRepository.validate,
  create: diagramRepository.create,
  update: diagramRepository.update,
  remove: diagramRepository.remove,
};
