import "server-only";
import { z } from "zod";
import { defineTool } from "@/ai/tools/define-tool";
import { vendorInput, projectVendorWire } from "../vendor-input";
import {
  requireGoogleDriveActiveBot as requireActiveBot,
  requireGoogleDriveProjectManagerBot as requireProjectManagerBot,
  recordGoogleDriveLinkedActivity as recordLinkedActivity,
} from "@/features/tooling";
import {
  argumentObject,
  eraseRegisteredTool,
  InvalidToolArgumentError,
  type RegisteredTool,
  type RegisteredToolEntry,
} from "@/ai/tools/contracts";
import { googleDriveSettings, type GoogleDriveDependencies, type GoogleDriveSettings } from "./settings";
import { driveJson, enc, fileParents, assertFileWithinAllowed } from "./transport";
import { parseFileId, parseEmail, parseDomain, optionalRimoraProject, withDriveAuth, type DriveFile } from "./support";

export function createDriveMoveAndShareTools(declared: GoogleDriveSettings, dependencies?: GoogleDriveDependencies): readonly RegisteredToolEntry[] {
  type FilesMoveInput = {
    fileId: string;
    folderId: string;
    rimoraProjectId?: number;
  };
  const filesMove: RegisteredTool<FilesMoveInput, { id: string; name: string; folderId: string }> = defineTool({
    name: "google_drive.files.move",
    version: 1,
    description: "Move a Google Drive file or folder into another permitted folder after operator approval.",
    capability: "google_drive",
    risk: "write",
    approval: "required",
    timeoutMs: declared.timeoutMs,
    maxResultBytes: declared.maxResultBytes,
    input: vendorInput<FilesMoveInput>({
      fileId: z.string(),
      folderId: z.string().describe("Destination folder id."),
      rimoraProjectId: z.number().int().min(1).optional(),
    }, (value) => {
      const input = argumentObject(value, ["fileId", "folderId", "rimoraProjectId"]);
      return {
        fileId: parseFileId(input.fileId, "fileId"),
        folderId: parseFileId(input.folderId, "folderId"),
        ...optionalRimoraProject(input.rimoraProjectId),
      };
    }),
    projectWireSchema: projectVendorWire,
    async execute(args, context) {
      const bot = await requireActiveBot(context.principal.agentId);
      await requireProjectManagerBot(bot, args.rimoraProjectId);
      await assertFileWithinAllowed(args.fileId, dependencies);
      await assertFileWithinAllowed(args.folderId, dependencies);
      const parents = await fileParents(args.fileId, dependencies);
      const params = new URLSearchParams({ supportsAllDrives: "true", fields: "id,name,parents" });
      params.set("addParents", args.folderId);
      if (parents.length) params.set("removeParents", parents.join(","));
      const moved = await driveJson<DriveFile>(
        "PATCH",
        `/drive/v3/files/${enc(args.fileId)}?${params.toString()}`,
        {},
        dependencies,
        "move",
      );
      await recordLinkedActivity(args.rimoraProjectId, bot, "google_drive_file_moved", `Moved Google Drive file ${args.fileId} into folder ${args.folderId}.`);
      return { id: args.fileId, name: String(moved?.name ?? ""), folderId: args.folderId };
    },
  });

  type PermissionsCreateInput = {
    fileId: string;
    type: "user" | "group" | "domain";
    role: "reader" | "commenter" | "writer";
    emailAddress?: string;
    domain?: string;
    sendNotificationEmail: boolean;
    rimoraProjectId?: number;
  };
  const permissionsCreate: RegisteredTool<PermissionsCreateInput, { permissionId: string; fileId: string; type: string; role: string }> = defineTool({
    name: "google_drive.permissions.create",
    version: 1,
    description: "Share a Google Drive file with a user, group, or domain after operator approval.",
    capability: "google_drive",
    risk: "write",
    approval: "required",
    timeoutMs: declared.timeoutMs,
    maxResultBytes: declared.maxResultBytes,
    input: vendorInput<PermissionsCreateInput>({
      fileId: z.string(),
      type: z.enum(["user", "group", "domain"]),
      role: z.enum(["reader", "commenter", "writer"]),
      emailAddress: z.string().describe("Required for type user or group.").optional(),
      domain: z.string().describe("Required for type domain.").optional(),
      sendNotificationEmail: z.boolean().describe("Default false.").optional(),
      rimoraProjectId: z.number().int().min(1).optional(),
    }, (value) => {
      const input = argumentObject(value, ["fileId", "type", "role", "emailAddress", "domain", "sendNotificationEmail", "rimoraProjectId"]);
      const type = input.type;
      if (type !== "user" && type !== "group" && type !== "domain") {
        throw new InvalidToolArgumentError("type must be user, group, or domain");
      }
      const role = input.role;
      if (role !== "reader" && role !== "commenter" && role !== "writer") {
        throw new InvalidToolArgumentError("role must be reader, commenter, or writer");
      }
      const { shareRoles } = googleDriveSettings();
      if (!shareRoles.includes(role)) {
        throw new InvalidToolArgumentError(`role is limited to ${shareRoles.join(", ")} by GOOGLE_DRIVE_ALLOWED_SHARE_ROLES`);
      }
      if (input.sendNotificationEmail !== undefined && typeof input.sendNotificationEmail !== "boolean") {
        throw new InvalidToolArgumentError("sendNotificationEmail must be a boolean");
      }
      if (type === "domain") {
        if (input.domain === undefined) throw new InvalidToolArgumentError("domain is required when type is domain");
        if (input.emailAddress !== undefined) throw new InvalidToolArgumentError("emailAddress is not used when type is domain");
      } else {
        if (input.emailAddress === undefined) throw new InvalidToolArgumentError("emailAddress is required when type is user or group");
        if (input.domain !== undefined) throw new InvalidToolArgumentError("domain is only used when type is domain");
      }
      return {
        fileId: parseFileId(input.fileId, "fileId"),
        type,
        role,
        ...(type === "domain" ? { domain: parseDomain(input.domain) } : { emailAddress: parseEmail(input.emailAddress, "emailAddress") }),
        sendNotificationEmail: input.sendNotificationEmail === true,
        ...optionalRimoraProject(input.rimoraProjectId),
      };
    }),
    projectWireSchema: projectVendorWire,
    async execute(args, context) {
      const bot = await requireActiveBot(context.principal.agentId);
      await requireProjectManagerBot(bot, args.rimoraProjectId);
      await assertFileWithinAllowed(args.fileId, dependencies);
      const created = await driveJson<{ id?: unknown }>(
        "POST",
        `/drive/v3/files/${enc(args.fileId)}/permissions?sendNotificationEmail=${args.sendNotificationEmail ? "true" : "false"}&fields=id&supportsAllDrives=true`,
        {
          type: args.type,
          role: args.role,
          ...(args.type === "domain" ? { domain: args.domain } : { emailAddress: args.emailAddress }),
        },
        dependencies,
        "permission create",
      );
      const target = args.type === "domain" ? args.domain : args.emailAddress;
      await recordLinkedActivity(
        args.rimoraProjectId,
        bot,
        "google_drive_permission_created",
        `Shared Google Drive item ${args.fileId} with ${args.type} ${target} as ${args.role}.`,
      );
      return { permissionId: String(created?.id ?? ""), fileId: args.fileId, type: args.type, role: args.role };
    },
  });

  return [
    eraseRegisteredTool(withDriveAuth(filesMove, { write: true, projectOf: (args) => args.rimoraProjectId })),
    eraseRegisteredTool(withDriveAuth(permissionsCreate, { write: true, projectOf: (args) => args.rimoraProjectId })),
  ];
}
