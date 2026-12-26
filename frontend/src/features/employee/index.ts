export {
  registerEmployeeAdmin,
  resetEmployeePasswordAdmin,
  setEmployeeActiveAdmin,
} from "./application/admin";
export {
  EMPLOYEE_PASSWORD_MISMATCH,
  EMPLOYEE_PASSWORD_REUSED,
  EMPLOYEE_PASSWORD_SHORT,
  EMPLOYEE_PASSWORD_WRONG,
  EMPLOYEE_REFUSAL,
  EMPLOYEE_SIGN_IN_FAULT,
  changePassword,
  signIn,
  signOut,
} from "./application/principal";
export type {
  EmployeeAccountRef,
  EmployeeDestination,
  EmployeePrincipalPorts,
  EmployeeSessionRef,
  PasswordChangeForm,
  SignInForm,
} from "./application/principal";
export type { EmployeeActionState } from "./application/state";
export type {
  EmployeeAdminPorts,
  EmployeeRegistration,
  RegisteredEmployee,
  RegisterEmployeeResult,
  ResetEmployeePassword,
  ResetEmployeePasswordResult,
} from "./application/admin";

export {
  EMPLOYEE_CHAT_SESSION_PATTERN,
  EMPLOYEE_ID_PATTERN,
  EMPLOYEE_SESSION_COOKIE,
  createEmployeeSession,
  employeeSessionTtlMs,
  getEmployeeSession,
  isLowercaseEmployeeId,
  requireEmployeeAccess,
  revokeAllEmployeeSessions,
  revokeCurrentEmployeeSession,
} from "./infrastructure/session";
export type { EmployeePrincipal } from "./infrastructure/session";

export { isEmployeeViewEnabled, EMPLOYEE_VIEW_DISABLED_MESSAGE } from "./infrastructure/employee-view";

export { parseEmployeeDestination, employeePasswordPath, employeeWorkstationPath } from "./domain/destination";
export type { EmployeeDestination as EmployeeDestinationRoute } from "./domain/destination";
export type {
  EmployeeAppearanceDTO,
  EmployeeWorkstationProjection,
  EmployeeAccountAdminRow,
  EmployeeOpenTask,
} from "./types";
export {
  parseEmployeeFallbackCreate,
  parseEmployeeFallbackUpdate,
  canTransitionFallbackTask,
} from "./domain/fallback-tasks";
export type {
  EmployeeFallbackStatus,
  EmployeeFallbackCreateInput,
  EmployeeFallbackUpdateInput,
} from "./domain/fallback-tasks";
export { normalizeDepartment, sameDepartmentScope } from "./domain/department-scope";
export {
  SMART_ROOM_ITEM_TYPES,
  isSafeSmartDisplayUrl,
  DEFAULT_DISPLAY_CONTENT,
  DEFAULT_ROOM_ITEMS,
  DEFAULT_SMART_WORKSTATION_PREFERENCES,
  MAX_SMART_ROOM_ITEMS,
  MAX_SMART_ROOM_DISPLAYS,
  MAX_SMART_DISPLAY_CONTENT_LENGTH,
  clampSmartRoomItem,
  clampSmartRoomItems,
  smartRoomItemPlanRotation,
  moveSmartRoomItem,
  parseSmartWorkstationPreferences,
} from "./domain/workstation-preferences";
export type {
  SmartRoomItemType,
  SmartDisplayContent,
  SmartRoomItem,
  SmartWorkstationPreferences,
} from "./domain/workstation-preferences";
export { MOD_WORKSPACE_WORKFLOWS, summarizeModWorkspaceTelemetry } from "./domain/mod-workspace-format";
export type {
  ModWorkspaceWorkflowId,
  ModWorkspaceWorkflowTelemetry,
  ModWorkspaceTelemetrySnapshot,
} from "./domain/mod-workspace-format";
export {
  MAX_MOD_WORKSPACE_WIDGET_CONTENT,
  MAX_MOD_WORKSPACE_WIDGETS,
  createDefaultModWorkspacePlan,
  parseModWorkspacePlan,
} from "./domain/mod-workspace-widget-plan";
export type {
  ModWorkspaceWidgetKind,
  ModWorkspaceWidgetRenderMode,
  ModWorkspaceWidgetAgent,
  ModWorkspaceWidget,
} from "./domain/mod-workspace-widget-plan";
export {
  sanitizeModWorkspaceMarkup,
  restrictedModWorkspaceDocument,
  displayErrorDocument,
  isSafeModWorkspaceUrl,
} from "./domain/mod-workspace-display";
export { getModWorkspaceTelemetry } from "./infrastructure/mod-workspace";

export { getEmployeeAdminContext } from "./infrastructure/admin";

export { getEmployeeOpenTaskCount, getEmployeeOpenTasks } from "./infrastructure/workstation-tasks";
export { getEmployeeDeskProjection } from "./infrastructure/workstation-projection";
export {
  getSmartWorkstationPreferences,
  saveSmartWorkstationPreferences,
} from "./infrastructure/workstation-preferences";
export { getSmartWorkstationData } from "./infrastructure/smart-workstation";
export type { SmartWorkstationNotice, SmartWorkstationData } from "./types";
export {
  createFallbackTask,
  getAssignedFallbackTask,
  getFallbackManagerDepartment,
  listFallbackDepartmentEmployees,
  listFallbackDepartmentTasks,
  transitionFallbackTask,
} from "./infrastructure/fallback-workstation";
export {
  createSwarmMapping,
  getSwarmCurrentMappings,
  getSwarmDepartmentEmployees,
  getSwarmManagerContext,
  getSwarmReservedAgentIds,
  revokeSwarmMapping,
  recordSwarmModelConfiguration,
  recordSwarmTaskDispatch,
} from "./infrastructure/swarm-workstation";
