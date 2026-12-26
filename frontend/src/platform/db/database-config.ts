/** Shared database URL and auth-token precedence for the app and read-only health probes. */
import { envValue } from "@/platform/config/env";
export function getDatabaseConfig() {
  return {
    url: envValue("TURSO_DATABASE_URL") ?? envValue("DATABASE_URL") ?? "file:./rimora.db",
    authToken: envValue("TURSO_AUTH_TOKEN") ?? envValue("DATABASE_AUTH_TOKEN"),
  };
}
