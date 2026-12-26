import "server-only";

// Transitional adapter: 15e will move these channel implementations behind this feature surface.
export { sendApprovalEmail, isSmtpConfigured } from "./channels/email";
