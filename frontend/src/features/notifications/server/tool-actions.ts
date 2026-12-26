import "server-only";

/**
 * Cross-feature seam for notifications tool operations (the tooling service
 * bindings consume them here); implementations stay in `infrastructure/`.
 */

export {
  acknowledgeRimoraNotification,
  listRimoraNotifications,
} from "../infrastructure/rimora-notification-operations";
