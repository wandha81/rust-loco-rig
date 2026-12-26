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
import { ToolExecutionError } from "@/features/tooling";
import { type GoogleDriveDependencies, type GoogleDriveSettings } from "./settings";
import { allowedFolders, configuredDefaultFolder, driveJson, driveSend, enc, assertFileWithinAllowed } from "./transport";
import {
  FOLDER_MIME,
  DOC_MIME,
  parseFileId,
  parseName,
  parseText,
  parseMimeType,
  optionalRimoraProject,
  parseContent,
  withDriveAuth,
  type DriveFile,
  multipartUpload,
} from "./support";

export function createDriveFileWriteTools(declared: GoogleDriveSettings, dependencies?: GoogleDriveDependencies): readonly RegisteredToolEntry[] {
  type FoldersCreateInput = {
    name: string;
    parentId?: string;
    rimoraProjectId?: number;
  };
  const foldersCreate: RegisteredTool<FoldersCreateInput, { id: string; name: string; webViewLink: string; parentId: string }> = defineTool({
    name: "google_drive.folders.create",
    version: 1,
    description: "Create a Google Drive folder (optionally inside a permitted parent) after operator approval.",
    capability: "google_drive",
    risk: "write",
    approval: "required",
    timeoutMs: declared.timeoutMs,
    maxResultBytes: declared.maxResultBytes,
    input: vendorInput<FoldersCreateInput>({
      name: z.string().min(1).max(240),
      parentId: z.string().optional(),
      rimoraProjectId: z.number().int().min(1).optional(),
    }, (value) => {
      const input = argumentObject(value, ["name", "parentId", "rimoraProjectId"]);
      return {
        name: parseName(input.name),
        ...(input.parentId !== undefined ? { parentId: parseFileId(input.parentId, "parentId") } : {}),
        ...optionalRimoraProject(input.rimoraProjectId),
      };
    }),
    projectWireSchema: projectVendorWire,
    async execute(args, context) {
      const bot = await requireActiveBot(context.principal.agentId);
      await requireProjectManagerBot(bot, args.rimoraProjectId);
      const parentId = args.parentId ?? configuredDefaultFolder();
      if (allowedFolders()) {
        if (!parentId) throw new ToolExecutionError("denied", "GOOGLE_DRIVE_ALLOWED_FOLDERS requires a parentId for new folders.");
        await assertFileWithinAllowed(parentId, dependencies);
      }
      const created = await driveJson<DriveFile>(
        "POST",
        "/drive/v3/files?fields=id,name,webViewLink,parents&supportsAllDrives=true",
        {
          name: args.name,
          mimeType: FOLDER_MIME,
          ...(parentId ? { parents: [parentId] } : {}),
        },
        dependencies,
        "folder create",
      );
      const id = String(created?.id ?? "");
      const webViewLink = String(created?.webViewLink ?? (id ? `https://drive.google.com/drive/folders/${id}` : ""));
      await recordLinkedActivity(args.rimoraProjectId, bot, "google_drive_folder_created", `Created Google Drive folder ${args.name}${webViewLink ? ` (${webViewLink})` : ""}.`);
      return { id, name: String(created?.name ?? args.name), webViewLink, parentId: parentId ?? "" };
    },
  });

  type FilesCreateInput = {
    name: string;
    content: string;
    mimeType: string;
    convertToGoogleDoc: boolean;
    parentId?: string;
    description?: string;
    rimoraProjectId?: number;
  };
  const filesCreate: RegisteredTool<FilesCreateInput, { id: string; name: string; mimeType: string; webViewLink: string }> = defineTool({
    name: "google_drive.files.create",
    version: 1,
    description: "Create a text file in Google Drive (optionally converted to a Google Doc) after operator approval.",
    capability: "google_drive",
    risk: "write",
    approval: "required",
    timeoutMs: declared.timeoutMs,
    maxResultBytes: declared.maxResultBytes,
    input: vendorInput<FilesCreateInput>({
      name: z.string().min(1).max(240),
      content: z.string().describe("UTF-8 file content (up to 48 KB)."),
      mimeType: z.string().describe("Default text/plain; ignored when convertToGoogleDoc is true.").optional(),
      convertToGoogleDoc: z.boolean().optional(),
      parentId: z.string().optional(),
      description: z.string().max(1000).optional(),
      rimoraProjectId: z.number().int().min(1).optional(),
    }, (value) => {
      const input = argumentObject(value, [
        "name", "content", "mimeType", "convertToGoogleDoc", "parentId", "description", "rimoraProjectId",
      ]);
      if (input.convertToGoogleDoc !== undefined && typeof input.convertToGoogleDoc !== "boolean") {
        throw new InvalidToolArgumentError("convertToGoogleDoc must be a boolean");
      }
      return {
        name: parseName(input.name),
        content: parseContent(input.content),
        mimeType: input.mimeType === undefined ? "text/plain" : parseMimeType(input.mimeType),
        convertToGoogleDoc: input.convertToGoogleDoc === true,
        ...(input.parentId !== undefined ? { parentId: parseFileId(input.parentId, "parentId") } : {}),
        ...(input.description !== undefined ? { description: parseText(input.description, "description", 0, 1_000) } : {}),
        ...optionalRimoraProject(input.rimoraProjectId),
      };
    }),
    projectWireSchema: projectVendorWire,
    async execute(args, context) {
      const bot = await requireActiveBot(context.principal.agentId);
      await requireProjectManagerBot(bot, args.rimoraProjectId);
      const parentId = args.parentId ?? configuredDefaultFolder();
      if (allowedFolders()) {
        if (!parentId) throw new ToolExecutionError("denied", "GOOGLE_DRIVE_ALLOWED_FOLDERS requires a parentId for new files.");
        await assertFileWithinAllowed(parentId, dependencies);
      }
      const targetMime = args.convertToGoogleDoc ? DOC_MIME : args.mimeType;
      const metadata = {
        name: args.name,
        mimeType: targetMime,
        ...(parentId ? { parents: [parentId] } : {}),
        ...(args.description !== undefined ? { description: args.description } : {}),
      };
      // Conversion requires the source body to be text/plain; the Drive API infers the result.
      const sourceMime = args.convertToGoogleDoc ? "text/plain" : args.mimeType;
      const upload = multipartUpload(metadata, args.content, sourceMime);
      const created = await driveSend<DriveFile>(
        "POST",
        "/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,webViewLink&supportsAllDrives=true",
        upload.body,
        upload.contentType,
        dependencies,
        "file create",
      );
      const id = String(created?.id ?? "");
      const webViewLink = String(created?.webViewLink ?? (id ? `https://docs.google.com/document/d/${id}/edit` : ""));
      await recordLinkedActivity(args.rimoraProjectId, bot, "google_drive_file_created", `Created Google Drive file ${args.name}${webViewLink ? ` (${webViewLink})` : ""}.`);
      return { id, name: String(created?.name ?? args.name), mimeType: String(created?.mimeType ?? targetMime), webViewLink };
    },
  });

  type FilesUpdateInput = {
    fileId: string;
    content?: string;
    name?: string;
    description?: string;
    rimoraProjectId?: number;
  };
  const filesUpdate: RegisteredTool<FilesUpdateInput, { id: string; name: string; updated: true; webViewLink: string }> = defineTool({
    name: "google_drive.files.update",
    version: 1,
    description: "Replace the text content or metadata of an existing Google Drive file after operator approval.",
    capability: "google_drive",
    risk: "write",
    approval: "required",
    timeoutMs: declared.timeoutMs,
    maxResultBytes: declared.maxResultBytes,
    input: vendorInput<FilesUpdateInput>({
      fileId: z.string(),
      content: z.string().describe("Replacement UTF-8 content (up to 48 KB); plain-text files only.").optional(),
      name: z.string().min(1).max(240).optional(),
      description: z.string().max(1000).optional(),
      rimoraProjectId: z.number().int().min(1).optional(),
    }, (value) => {
      const input = argumentObject(value, ["fileId", "content", "name", "description", "rimoraProjectId"]);
      const out = {
        fileId: parseFileId(input.fileId, "fileId"),
        ...(input.content !== undefined ? { content: parseContent(input.content) } : {}),
        ...(input.name !== undefined ? { name: parseName(input.name) } : {}),
        ...(input.description !== undefined ? { description: parseText(input.description, "description", 0, 1_000) } : {}),
        ...optionalRimoraProject(input.rimoraProjectId),
      };
      if (out.content === undefined && out.name === undefined && out.description === undefined) {
        throw new InvalidToolArgumentError("Provide content, name, or description to update");
      }
      return out;
    }),
    projectWireSchema: projectVendorWire,
    async execute(args, context) {
      const bot = await requireActiveBot(context.principal.agentId);
      await requireProjectManagerBot(bot, args.rimoraProjectId);
      await assertFileWithinAllowed(args.fileId, dependencies);
      if (args.content !== undefined) {
        const meta = await driveJson<DriveFile>(
          "GET",
          `/drive/v3/files/${enc(args.fileId)}?fields=id,mimeType&supportsAllDrives=true`,
          undefined,
          dependencies,
          "metadata read",
        );
        const mimeType = String(meta?.mimeType ?? "");
        if (mimeType.startsWith("application/vnd.google-apps.")) {
          throw new ToolExecutionError("validation", "Workspace documents cannot be replaced as text; edit the source file or create a new one.");
        }
        await driveSend<unknown>(
          "PATCH",
          `/upload/drive/v3/files/${enc(args.fileId)}?uploadType=media&supportsAllDrives=true`,
          args.content,
          "text/plain; charset=UTF-8",
          dependencies,
          "content update",
        );
      }
      if (args.name !== undefined || args.description !== undefined) {
        await driveJson<DriveFile>(
          "PATCH",
          `/drive/v3/files/${enc(args.fileId)}?fields=id,name,webViewLink&supportsAllDrives=true`,
          {
            ...(args.name !== undefined ? { name: args.name } : {}),
            ...(args.description !== undefined ? { description: args.description } : {}),
          },
          dependencies,
          "metadata update",
        );
      }
      const finalMeta = await driveJson<DriveFile>(
        "GET",
        `/drive/v3/files/${enc(args.fileId)}?fields=id,name,webViewLink&supportsAllDrives=true`,
        undefined,
        dependencies,
        "metadata read",
      );
      await recordLinkedActivity(args.rimoraProjectId, bot, "google_drive_file_updated", `Updated Google Drive file ${args.fileId}.`);
      return {
        id: args.fileId,
        name: String(finalMeta?.name ?? args.name ?? ""),
        updated: true,
        webViewLink: String(finalMeta?.webViewLink ?? ""),
      };
    },
  });

  return [
    eraseRegisteredTool(withDriveAuth(foldersCreate, { write: true, projectOf: (args) => args.rimoraProjectId })),
    eraseRegisteredTool(withDriveAuth(filesCreate, { write: true, projectOf: (args) => args.rimoraProjectId })),
    eraseRegisteredTool(withDriveAuth(filesUpdate, { write: true, projectOf: (args) => args.rimoraProjectId })),
  ];
}
