import { z } from "zod";
import type { VisitorManageInput } from "@/features/workspace";
import { argumentObject, InvalidToolArgumentError, type JsonSchema } from "@/ai/tools/contracts";
import { parsePositiveInt, parseOptionalInt, parseText, PAGINATION_MAX } from "./input-utils";

function parseNotificationsList(value: unknown): { unreadOnly: boolean; limit: number } {
  const input = argumentObject(value, ["unreadOnly", "limit"]);
  if (input.unreadOnly !== undefined && typeof input.unreadOnly !== "boolean") {
    throw new InvalidToolArgumentError("unreadOnly must be a boolean");
  }
  return { unreadOnly: input.unreadOnly === true, limit: parseOptionalInt(input.limit, "limit", 1, PAGINATION_MAX) ?? 25 };
}

function parseNotificationsAck(value: unknown): { id: number; dismiss: boolean } {
  const input = argumentObject(value, ["id", "dismiss"]);
  if (input.dismiss !== undefined && typeof input.dismiss !== "boolean") {
    throw new InvalidToolArgumentError("dismiss must be a boolean");
  }
  return { id: parsePositiveInt(input.id, "id"), dismiss: input.dismiss === true };
}

function parseVisitorsList(value: unknown): { activeOnly: boolean; limit: number } {
  const input = argumentObject(value, ["activeOnly", "limit"]);
  if (input.activeOnly !== undefined && typeof input.activeOnly !== "boolean") {
    throw new InvalidToolArgumentError("activeOnly must be a boolean");
  }
  return { activeOnly: input.activeOnly === true, limit: parseOptionalInt(input.limit, "limit", 1, PAGINATION_MAX) ?? 25 };
}

function parseVisitorsManage(value: unknown): VisitorManageInput {
  const input = argumentObject(value, ["action", "fullName", "company", "purpose", "hostId", "id"]);
  if (input.action === "check_in") {
    return {
      action: "check_in",
      fullName: parseText(input.fullName, "fullName", 2, 80),
      company: input.company === undefined ? "" : parseText(input.company, "company", 0, 80),
      purpose: parseText(input.purpose, "purpose", 2, 200),
      hostId: input.hostId === undefined || input.hostId === null ? null : parsePositiveInt(input.hostId, "hostId"),
    };
  }
  if (input.action === "check_out") {
    return { action: "check_out", id: parsePositiveInt(input.id, "id") };
  }
  throw new InvalidToolArgumentError("action must be check_in or check_out");
}

const limit = z.number().int().min(1).max(PAGINATION_MAX).optional();
const id = z.number().int().min(1);
export const notificationsListInput = z.preprocess(parseNotificationsList, z.strictObject({
  unreadOnly: z.boolean().optional(), limit,
}).transform(input => input as ReturnType<typeof parseNotificationsList>));
export const notificationsAckInput = z.preprocess(parseNotificationsAck, z.strictObject({
  id, dismiss: z.boolean().optional(),
}).transform(input => input as ReturnType<typeof parseNotificationsAck>));
export const visitorsListInput = z.preprocess(parseVisitorsList, z.strictObject({
  activeOnly: z.boolean().optional(), limit,
}).transform(input => input as ReturnType<typeof parseVisitorsList>));
export const visitorsManageInput = z.preprocess(parseVisitorsManage, z.strictObject({
  action: z.enum(["check_in", "check_out"]),
  fullName: z.string().min(2).max(80).optional(),
  company: z.string().max(80).optional(),
  purpose: z.string().min(2).max(200).optional(),
  hostId: id.nullable().optional(),
  id: id.optional(),
}).transform(input => input as VisitorManageInput));

/** Preserve the nullable type array and omit unadvertised safe-integer maxima. */
export function projectInboxVisitorWire({ type, additionalProperties, required, properties }: JsonSchema): JsonSchema {
  if (properties?.id) delete properties.id.maximum;
  if (properties?.hostId) {
    const { anyOf } = properties.hostId as JsonSchema & { anyOf: JsonSchema[] };
    const [number] = anyOf;
    delete number.maximum;
    properties.hostId = { ...number, type: ["integer", "null"] };
  }
  return { type, additionalProperties, ...(required ? { required } : {}), properties };
}
