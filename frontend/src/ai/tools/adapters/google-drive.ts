import "server-only";
import { type RegisteredToolEntry } from "@/ai/tools/contracts";
import { googleDriveSettings, type GoogleDriveDependencies } from "@/ai/tools/adapters/google-drive/settings";
import { createDriveReadTools } from "@/ai/tools/adapters/google-drive/reads";
import { createDriveFileWriteTools } from "@/ai/tools/adapters/google-drive/folders-files";
import { createDriveMoveAndShareTools } from "@/ai/tools/adapters/google-drive/moves-permissions";

export { GOOGLE_DRIVE_LIMITS, googleDriveSettings, type ShareRole, type GoogleDriveSettings, type GoogleDriveDependencies } from "@/ai/tools/adapters/google-drive/settings";

export function createGoogleDriveTools(dependencies?: GoogleDriveDependencies): readonly RegisteredToolEntry[] {
  // Declared budgets are fixed when the registry is built; every call re-reads the live settings.
  const declared = googleDriveSettings();
  return [
    ...createDriveReadTools(declared, dependencies),
    ...createDriveFileWriteTools(declared, dependencies),
    ...createDriveMoveAndShareTools(declared, dependencies),
  ];
}

export const GOOGLE_DRIVE_TOOLS: readonly RegisteredToolEntry[] = createGoogleDriveTools();
