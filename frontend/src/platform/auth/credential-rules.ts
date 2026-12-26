/** Normalize a credential label without exposing whether it matched. */
export function normalizeEnterpriseName(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/\s+/gu, " ").trim().slice(0, 80).toLowerCase();
}

/** Username uniqueness is enforced on this case-folded ASCII representation. */
export function normalizeWorkspaceUsername(value: unknown): string {
  if (typeof value !== "string") return "";
  const username = value.trim();
  if (username.length < 1 || username.length > 80 || !/^[a-zA-Z0-9._-]+$/.test(username)) return "";
  return username.toLowerCase();
}

export function validateEnterpriseName(value: unknown): string | null {
  if (typeof value !== "string") return "Enter an enterprise name between 1 and 80 characters.";
  const clean = value.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/\s+/gu, " ").trim();
  return clean.length >= 1 && clean.length <= 80 ? null : "Enter an enterprise name between 1 and 80 characters.";
}
