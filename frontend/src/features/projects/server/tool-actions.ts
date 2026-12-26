import "server-only";

/**
 * Cross-feature seam for projects tool operations (the tooling service
 * bindings consume them here); implementations stay in `infrastructure/`.
 */

export {
  createDatabaseTask,
  getDatabaseProject,
  listDatabaseProjects,
  listDatabaseTasks,
  updateDatabaseTask,
} from "../infrastructure/database-operations";
export {
  writeProjectPhaseStatus,
  type ProjectPhaseWrite,
} from "../infrastructure/phase-service";
export { prepareRimoraProjectCreate } from "../infrastructure/rimora-project-handoff";
export {
  listRimoraProjectReports,
  readRimoraProjectPhases,
} from "../infrastructure/rimora-project-reads";
export {
  archiveRimoraProject,
  assignRimoraProjectMember,
  deleteRimoraTask,
  removeRimoraProjectMember,
  requestRimoraProjectStatus,
  updateRimoraProject,
} from "../infrastructure/rimora-project-writes";
export { recordRimoraProjectSprint } from "../infrastructure/rimora-sprint";
