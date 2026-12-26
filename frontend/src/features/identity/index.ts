export {
  AUTH_CONFIGURATION_ERROR,
  DEFAULT_ENTERPRISE_NAME,
  DEFAULT_WORKSPACE_USERNAME,
  LEGACY_OPERATOR_IDENTITY_KEY,
  WORKSPACE_INITIAL_PASSWORD_ERROR,
  checkWorkspaceAuthState,
  ensureWorkspaceLogin,
  getWorkspaceLoginBranding,
  normalizeEnterpriseName,
  normalizeWorkspaceUsername,
  validateEnterpriseName,
} from "./infrastructure/bootstrap";
export type { WorkspaceAuthStatus } from "./infrastructure/bootstrap";
export type { OperatorResolutionState } from "@/platform/auth/ceo";
export { staffAccess, sessionOnly, staffApiAccess } from "./server/access";
export { getActingRole } from "./server/acting-role";
export { workspaceCeo } from "./server/owner-ceo";
export {
  AUTH_DEMO_PASSWORD,
  AUTH_DEMO_SETTINGS,
  AUTH_DEMO_SIGN_IN,
  AUTH_NAME_UPDATED,
  AUTH_SESSION_FAULT,
  AUTH_SIGN_IN_FAULT,
  changeWorkspacePassword,
  signIn,
  signOut,
  updateEnterpriseName,
} from "./application/auth";
export type { AuthActionState, AuthPorts } from "./application/auth";

export {
  GUEST_GRANT_COOKIE,
  GUEST_GRANT_TTL_MS,
  compareGuestCodes,
  createVisitorAccessCredential,
  getAccessExpiry,
  getGuestVisitor,
  issueVisitorAccessCode,
  verifyGuestAdmission,
} from "./infrastructure/guest";
export type { GuestAdmissionResult } from "./infrastructure/guest";
export {
  ACCESS_CODE_LENGTH,
  GUEST_GATE_FAILURE_MESSAGE,
  guestGreeting,
  isGuestGender,
  normalizeAccessWindowHours,
  normalizeGuestName,
} from "./domain/guest-gate";
export type { GuestGender } from "./domain/guest-gate";
export {
  pruneRateLimitBuckets,
  rateLimitKey,
  requestRateLimitIdentity,
  takeRateLimitSlot,
} from "./infrastructure/rate-limit";

export { getStoredOperator, type StoredOperatorResolution } from "./infrastructure/operator";
export { operatorResolutionError } from "@/platform/auth/operator-wording";

export {
  STAFF_SESSION_COOKIE,
  STAFF_SESSION_TTL_MS,
  createSession,
  getSession,
  isSessionActive,
  requireSession,
  requireStaffAccess,
  revokeCurrentSession,
} from "./infrastructure/session";
export type { SessionPrincipal, StaffAccess } from "./infrastructure/session";
