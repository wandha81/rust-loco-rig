/**
 * Guest access-code protocol constants shared between identity (issuance and
 * verification) and the tour gate form (presentation). Pure values only —
 * the guest-gate rules themselves stay in `features/identity/domain`.
 */
export const ACCESS_CODE_LENGTH = 6;
export const GUEST_GATE_FAILURE_MESSAGE = "That access code is not valid, or the visit has ended.";
