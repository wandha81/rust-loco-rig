import "server-only";
import { conveneMeeting } from "../infrastructure/meetings";

export const meetingDeps = {
  convene: conveneMeeting,
};
