import { z } from "zod";
import type { MeetingConveneInput } from "@/features/meetings";
import { validateAgenda } from "@/features/meetings";;
import { argumentObject, InvalidToolArgumentError, type JsonSchema } from "@/ai/tools/contracts";
import { parsePositiveInt, parsePagination, parseText, PAGINATION_MAX } from "./input-utils";

function parseMeetingsList(value: unknown): { limit: number; offset: number } {
  return parsePagination(argumentObject(value, ["limit", "offset"]));
}

function parseMeetingsConvene(value: unknown): MeetingConveneInput {
  const input = argumentObject(value, ["kind", "inviteeIds", "agenda", "room"]);
  if (input.kind !== "discussion" && input.kind !== "summon" && input.kind !== "smallTalk") {
    throw new InvalidToolArgumentError("kind must be discussion, summon, or smallTalk");
  }
  if (!Array.isArray(input.inviteeIds) || input.inviteeIds.length === 0 || input.inviteeIds.length > 8) {
    throw new InvalidToolArgumentError("inviteeIds must contain 1–8 bot IDs");
  }
  const inviteeIds = [...new Set(input.inviteeIds.map((id) => parsePositiveInt(id, "inviteeIds[]")))];
  const checkedAgenda = validateAgenda(input.agenda);
  if (!checkedAgenda.agenda) throw new InvalidToolArgumentError(checkedAgenda.error ?? "Invalid agenda");
  const room = input.room === undefined ? undefined : parseText(input.room, "room", 1, 40);
  return {
    kind: input.kind,
    inviteeIds,
    agenda: checkedAgenda.agenda,
    ...(room !== undefined ? { room } : {}),
  };
}

export const meetingsListInput = z.preprocess(parseMeetingsList, z.strictObject({
  limit: z.number().int().min(1).max(PAGINATION_MAX).optional(),
  offset: z.number().int().min(0).optional(),
}).transform(input => input as ReturnType<typeof parseMeetingsList>));
export const meetingsConveneInput = z.preprocess(parseMeetingsConvene, z.strictObject({
  kind: z.enum(["discussion", "summon", "smallTalk"]),
  inviteeIds: z.array(z.number().int().min(1)),
  agenda: z.string().min(10).max(600),
  room: z.string().max(40).optional(),
}));

export function projectMeetingWire({ type, additionalProperties, required, properties }: JsonSchema): JsonSchema {
  delete properties!.inviteeIds.items!.maximum;
  return { type, additionalProperties, required, properties };
}
