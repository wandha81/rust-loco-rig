export type EnterpriseMode = "demo" | "clean";

export const ENTERPRISE_SCOPES = ["clean_projects", "clean_enterprise"] as const;
export type EnterpriseScope = (typeof ENTERPRISE_SCOPES)[number];

export interface EnterpriseResetDTO {
  mode: EnterpriseMode;
  scope: EnterpriseScope;
  note: string;
  actorName: string;
  createdAt: string;
}
