/**
 * Shared vocabulary for the agents console: the default User-Agent sent on
 * model requests and the per-slot API key labels. Extracted from
 * AgentsConsole.tsx (slice 4w) so the console sub-components can share them
 * without importing the console module (which would cycle).
 */
export const DEFAULT_USER_AGENT = "rimora/1.0";
export const keySlotLabel = (index: number) => index === 0 ? "Primary key" : `Alternate key ${index}`;
