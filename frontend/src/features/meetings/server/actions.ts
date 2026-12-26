"use server";

import { z } from "zod";
import { staffAccess } from "@/features/identity";
import { defineAction } from "@/platform/actions/define-action";
import { ConveneInput } from "../infrastructure/meetings";
import type { MeetingDTO } from "../domain/meeting-dto";
import type { ActionResult } from "@/shared/result";
import { holdMeeting as convene } from "../application/convene";
import { meetingDeps } from "./deps";

const meetingInput = z.transform((raw: ConveneInput) => raw);

const hold = defineAction({
  access: staffAccess,
  input: meetingInput,
  invalid: "Choose a small talk, a discussion or an urgent meeting.",
  run: (input: ConveneInput) => convene(input, meetingDeps),
});

/**
 * Server-action wrapper around the meeting engine. The browser uses `/api/meetings`;
 * this action exists so the office view can trigger the 3D walk-in from a client component.
 */
export async function holdMeeting(input: ConveneInput): Promise<ActionResult<MeetingDTO>> {
  return hold(input);
}
