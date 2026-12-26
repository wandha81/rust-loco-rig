import { Rank } from "@/shared/rank";;

/**
 * Shared leaves for the contexts console: the draft document shape and
 * its empty initial value. Extracted verbatim (slice 4am).
 */
export interface Draft {
  title: string;
  body: string;
  audience: Rank;
}

export const emptyDraft: Draft = { title: "", body: "", audience: "staff" };
