import "server-only";

/**
 * Cross-feature seam for versioned artifact helpers (delegation audit,
 * contracts, identity, and report engines consume the redactor and the
 * versioned-operation wrapper here); the implementation stays in
 * `infrastructure/versioned`.
 */
export { versionedOperation } from "../infrastructure/versioned";
