/**
 * Shared leaves for the skills console: the skill draft shape and its
 * empty initial value. Extracted verbatim (slice 4ar).
 */
export interface Draft {
  name: string;
  category: string;
  definition: string;
  /** The SKILL.md picked for upload; the server re-validates its text before anything is saved. */
  file: File | null;
}

export const emptyDraft: Draft = { name: "", category: "General", definition: "", file: null };
