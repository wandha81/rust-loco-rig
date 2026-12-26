import "server-only";
import { meetingReadRepository } from "../infrastructure/read-models";
import type { Workspace } from "@/features/workspace";
import type { MeetingDTO } from "../domain/meeting-dto";

/** App/loaders read seam for meetings; persistence stays in `infrastructure/read-models`. */
export function getMeetings(workspace?: Workspace, limit = 20): Promise<MeetingDTO[]> {
  return meetingReadRepository.list(workspace, limit);
}

/** One persisted meeting by id, with the caller and room resolved, or null when it is gone. */
export function getMeetingById(id: number, workspace?: Workspace): Promise<MeetingDTO | null> {
  return meetingReadRepository.getById(id, workspace);
}
