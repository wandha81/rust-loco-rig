import "server-only";
import { cleanStartRepository } from "../infrastructure/clean-start";

/** The single binding for the clean-start transition. */
export const cleanStartDeps = {
  validate: cleanStartRepository.validate,
  ownerCeo: cleanStartRepository.ownerCeo,
  execute: cleanStartRepository.execute,
  afterStart: cleanStartRepository.afterStart,
};
