/** Input for `rimora.visitors.manage` (workspace visitor-log vocabulary). */
export type VisitorManageInput =
  | { action: "check_in"; fullName: string; company: string; purpose: string; hostId: number | null }
  | { action: "check_out"; id: number };
