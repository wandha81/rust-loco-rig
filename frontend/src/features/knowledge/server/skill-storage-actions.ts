import "server-only";

/**
 * Cross-feature seam for skill-file storage primitives (delivery skill
 * sync/backfill consume them here); storage stays in
 * `infrastructure/skills-storage`.
 */
export { isManagedSkillRelPath, loadSkillBody, managedSkillRelPath, readSkillFile, writeSkillFileAtomic } from "../infrastructure/skills-storage";
