import type { DepartmentDTO } from "./departments";

/** Input for `rimora.config.update` (workspace configuration tool). */
export interface ConfigUpdateInput {
  masterPrompt?: string;
  maxProjectsPerStaff?: number;
  departments?: DepartmentDTO[];
  defaultUserAgent?: string;
  dressCodeDay?: { action: "upsert"; date: string; label: string; style: string } | { action: "remove"; date: string };
}
