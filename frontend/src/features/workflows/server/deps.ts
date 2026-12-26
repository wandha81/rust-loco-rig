import "server-only";
import { workflowRepository } from "../infrastructure/definitions";

export const workflowDeps = {
  text: workflowRepository.text,
  graph: workflowRepository.graph,
  imported: workflowRepository.imported,
  create: workflowRepository.create,
  update: workflowRepository.update,
  remove: workflowRepository.remove,
};
