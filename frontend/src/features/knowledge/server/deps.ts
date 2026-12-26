import "server-only";
import { contextRepository } from "../infrastructure/contexts";
import { skillRepository } from "../infrastructure/skills";

/** The single binding for the skill and context use cases. */
export const skillDeps = {
  save: skillRepository.save,
  remove: skillRepository.remove,
};

export const contextDeps = {
  workspace: contextRepository.workspace,
  author: contextRepository.author,
  validate: contextRepository.validate,
  insert: contextRepository.insert,
  update: contextRepository.update,
  notify: contextRepository.notify,
  remove: contextRepository.remove,
  saveShared: contextRepository.saveShared,
};
