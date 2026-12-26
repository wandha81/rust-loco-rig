import "server-only";
import { z } from "zod";
import { defineTool } from "@/ai/tools/define-tool";
import { vendorInput, projectVendorWire } from "../vendor-input";
import {
  argumentObject,
  eraseRegisteredTool,
  InvalidToolArgumentError,
  type RegisteredTool,
  type RegisteredToolEntry,
} from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";
import { googleDriveSettings, type GoogleDriveDependencies, type GoogleDriveSettings } from "./settings";
import { FILE_ID_RE, driveJson, driveText, enc, assertFileWithinAllowed, resolveListFolder } from "./transport";
import {
  parseFileId,
  parseText,
  parsePositiveInt,
  parseQuery,
  parseOrderBy,
  withDriveAuth,
  type DriveFile,
  toFileSummary,
  LIST_FIELDS,
  exportMimeFor,
} from "./support";

export function createDriveReadTools(declared: GoogleDriveSettings, dependencies?: GoogleDriveDependencies): readonly RegisteredToolEntry[] {
  type FilesListInput = {
    folderId?: string;
    q?: string;
    orderBy?: string;
    pageSize: number;
    pageToken?: string;
  };
  const filesList: RegisteredTool<FilesListInput, {
    folderId: string;
    files: ReturnType<typeof toFileSummary>[];
    nextPageToken?: string;
  }> = defineTool({
    name: "google_drive.files.list",
    version: 1,
    description: "List Google Drive files and folders inside one folder, optionally filtered by a Drive query.",
    capability: "google_drive",
    risk: "read",
    approval: "never",
    timeoutMs: declared.timeoutMs,
    maxResultBytes: declared.maxResultBytes,
    input: vendorInput<FilesListInput>({
      folderId: z.string().describe("Folder id (defaults to GOOGLE_DRIVE_DEFAULT_FOLDER_ID).").optional(),
      q: z.string().max(400).describe("Additional Drive query, ANDed with the folder scope.").optional(),
      orderBy: z.string().describe("e.g. modifiedTime desc").optional(),
      pageSize: z.number().int().min(1).max(100).optional(),
      pageToken: z.string().optional(),
    }, (value) => {
      const input = argumentObject(value, ["folderId", "q", "orderBy", "pageSize", "pageToken"]);
      const { pageSize: defaultPageSize, maxPageSize } = googleDriveSettings();
      const pageSize = input.pageSize === undefined
        ? defaultPageSize
        : Math.min(parsePositiveInt(input.pageSize, "pageSize"), maxPageSize);
      const pageToken = input.pageToken === undefined ? undefined : parseText(input.pageToken, "pageToken", 1, 400);
      return {
        ...(input.folderId !== undefined ? { folderId: parseFileId(input.folderId, "folderId") } : {}),
        ...(input.q !== undefined ? { q: parseQuery(input.q) } : {}),
        ...(input.orderBy !== undefined ? { orderBy: parseOrderBy(input.orderBy) } : {}),
        pageSize,
        ...(pageToken ? { pageToken } : {}),
      };
    }),
    projectWireSchema: projectVendorWire,
    async execute(args) {
      const folderId = await resolveListFolder(args.folderId);
      if (folderId) await assertFileWithinAllowed(folderId, dependencies);
      const clauses = ["trashed = false"];
      // The caller's expression is parenthesised so its own `or` cannot widen the folder scope.
      if (args.q) clauses.push(`(${args.q})`);
      if (folderId) clauses.push(`'${folderId}' in parents`);
      const params = new URLSearchParams({
        q: clauses.join(" and "),
        pageSize: String(args.pageSize),
        fields: LIST_FIELDS,
        supportsAllDrives: "true",
        includeItemsFromAllDrives: "true",
      });
      if (args.orderBy) params.set("orderBy", args.orderBy);
      if (args.pageToken) params.set("pageToken", args.pageToken);
      const data = await driveJson<{ files?: DriveFile[]; nextPageToken?: unknown }>(
        "GET",
        `/drive/v3/files?${params.toString()}`,
        undefined,
        dependencies,
        "list",
      );
      return {
        folderId: folderId ?? "root",
        files: (Array.isArray(data?.files) ? data.files : []).map(toFileSummary),
        ...(typeof data?.nextPageToken === "string" && data.nextPageToken ? { nextPageToken: data.nextPageToken } : {}),
      };
    },
  });

  type FilesGetInput = { fileId: string };
  const filesGet: RegisteredTool<FilesGetInput, ReturnType<typeof toFileSummary> & {
    createdTime: string;
    parents: string[];
    owner: string;
    description: string;
  }> = defineTool({
    name: "google_drive.files.get",
    version: 1,
    description: "Read metadata for one Google Drive file or folder by id.",
    capability: "google_drive",
    risk: "read",
    approval: "never",
    timeoutMs: declared.timeoutMs,
    maxResultBytes: declared.maxResultBytes,
    input: vendorInput<FilesGetInput>({
      fileId: z.string(),
    }, (value) => {
      const input = argumentObject(value, ["fileId"]);
      return { fileId: parseFileId(input.fileId, "fileId") };
    }),
    projectWireSchema: projectVendorWire,
    async execute(args) {
      await assertFileWithinAllowed(args.fileId, dependencies);
      const file = await driveJson<DriveFile & { owners?: unknown }>(
        "GET",
        `/drive/v3/files/${enc(args.fileId)}?fields=id,name,mimeType,size,modifiedTime,createdTime,webViewLink,parents,trashed,description,owners&supportsAllDrives=true`,
        undefined,
        dependencies,
        "metadata read",
      );
      const owners = Array.isArray(file?.owners) ? file.owners as Array<Record<string, unknown>> : [];
      return {
        ...toFileSummary(file ?? {}),
        createdTime: String(file?.createdTime ?? ""),
        parents: Array.isArray(file?.parents) ? file.parents.map(String).filter((id) => FILE_ID_RE.test(id)) : [],
        owner: String(owners[0]?.displayName ?? owners[0]?.emailAddress ?? ""),
        description: typeof file?.description === "string" ? file.description.slice(0, 600) : "",
      };
    },
  });

  type FilesReadInput = { fileId: string; maxChars: number };
  const filesRead: RegisteredTool<FilesReadInput, {
    id: string;
    name: string;
    mimeType: string;
    text: string;
    truncated: boolean;
    binary?: boolean;
    note?: string;
  }> = defineTool({
    name: "google_drive.files.read",
    version: 1,
    description: "Read a Google Doc, Sheet, or text file as bounded plain text (CSV for spreadsheets).",
    capability: "google_drive",
    risk: "read",
    approval: "never",
    timeoutMs: declared.timeoutMs,
    maxResultBytes: declared.maxResultBytes,
    input: vendorInput<FilesReadInput>({
      fileId: z.string(),
      maxChars: z.number().int().min(1000).max(48000).optional(),
    }, (value) => {
      const input = argumentObject(value, ["fileId", "maxChars"]);
      const { readChars } = googleDriveSettings();
      // One knob is both the default and the ceiling, so an operator cap cannot be bypassed
      // by asking for the maximum in the argument.
      const maxChars = input.maxChars === undefined
        ? readChars
        : Math.min(parsePositiveInt(input.maxChars, "maxChars"), readChars);
      if (maxChars < 1_000) throw new InvalidToolArgumentError("maxChars must be at least 1000");
      return { fileId: parseFileId(input.fileId, "fileId"), maxChars };
    }),
    projectWireSchema: projectVendorWire,
    async execute(args) {
      await assertFileWithinAllowed(args.fileId, dependencies);
      const meta = await driveJson<DriveFile>(
        "GET",
        `/drive/v3/files/${enc(args.fileId)}?fields=id,name,mimeType&supportsAllDrives=true`,
        undefined,
        dependencies,
        "metadata read",
      );
      const mimeType = String(meta?.mimeType ?? "");
      const name = String(meta?.name ?? "");
      const exportMime = exportMimeFor(mimeType);
      if (mimeType.startsWith("application/vnd.google-apps.") && !exportMime) {
        throw new ToolExecutionError("validation", `Google Workspace type ${mimeType} has no text export.`);
      }
      const text = exportMime
        ? await driveText(`/drive/v3/files/${enc(args.fileId)}/export?mimeType=${enc(exportMime)}&supportsAllDrives=true`, dependencies, "export")
        : await driveText(`/drive/v3/files/${enc(args.fileId)}?alt=media&supportsAllDrives=true`, dependencies, "download");
      if (text.includes("\u0000")) {
        return {
          id: args.fileId,
          name,
          mimeType,
          text: "",
          truncated: false,
          binary: true,
          note: "The file is binary; only its metadata is returned.",
        };
      }
      const truncated = text.length > args.maxChars;
      return { id: args.fileId, name, mimeType, text: text.slice(0, args.maxChars), truncated };
    },
  });

  type PermissionsListInput = { fileId: string };
  const permissionsList: RegisteredTool<PermissionsListInput, Array<{
    id: string;
    type: string;
    role: string;
    emailAddress: string;
    domain: string;
    displayName: string;
  }>> = defineTool({
    name: "google_drive.permissions.list",
    version: 1,
    description: "List the sharing permissions on one Google Drive file or folder.",
    capability: "google_drive",
    risk: "read",
    approval: "never",
    timeoutMs: declared.timeoutMs,
    maxResultBytes: declared.maxResultBytes,
    input: vendorInput<PermissionsListInput>({
      fileId: z.string(),
    }, (value) => {
      const input = argumentObject(value, ["fileId"]);
      return { fileId: parseFileId(input.fileId, "fileId") };
    }),
    projectWireSchema: projectVendorWire,
    async execute(args) {
      await assertFileWithinAllowed(args.fileId, dependencies);
      const data = await driveJson<{ permissions?: Array<Record<string, unknown>> }>(
        "GET",
        `/drive/v3/files/${enc(args.fileId)}/permissions?fields=permissions(id,type,role,emailAddress,domain,displayName)&supportsAllDrives=true`,
        undefined,
        dependencies,
        "permission list",
      );
      return (Array.isArray(data?.permissions) ? data.permissions : []).slice(0, googleDriveSettings().maxPermissions).map((permission) => ({
        id: String(permission.id ?? ""),
        type: String(permission.type ?? ""),
        role: String(permission.role ?? ""),
        emailAddress: String(permission.emailAddress ?? ""),
        domain: String(permission.domain ?? ""),
        displayName: String(permission.displayName ?? ""),
      }));
    },
  });

  return [
    eraseRegisteredTool(withDriveAuth(filesList)),
    eraseRegisteredTool(withDriveAuth(filesGet)),
    eraseRegisteredTool(withDriveAuth(filesRead)),
    eraseRegisteredTool(withDriveAuth(permissionsList)),
  ];
}
