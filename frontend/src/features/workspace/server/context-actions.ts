import "server-only";

/**
 * Cross-feature seam for workspace context prompts (the delivery phase
 * artifact writers consume them here); loaders stay in `server/loaders`.
 */
export { getContextPrompt } from "./loaders";
