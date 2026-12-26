import "server-only";
import { activityWriter } from "../application/activity";
import { projectHistory } from "../infrastructure/portfolio";

export const logProjectActivity = activityWriter(projectHistory);
