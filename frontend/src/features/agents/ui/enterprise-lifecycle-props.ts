import type { EnterpriseMode, EnterpriseResetDTO } from "@/features/workspace";

/** Feature-owned view model for the enterprise lifecycle card (moved out of the app page-contracts aggregate in WP4 slice 4c). */
export interface EnterpriseLifecycleWorkspaceProps {
  enterpriseMode: EnterpriseMode;
  latestEnterpriseReset: EnterpriseResetDTO | null;
  activeProjects: number;
  retireCount: number;
}
