export const FINANCE_CATEGORIES = ["licences", "infrastructure", "vendor", "travel", "other", "adjustment"] as const;

export type FinanceCategory = (typeof FINANCE_CATEGORIES)[number];

export const FINANCE_CATEGORY_LABEL: Record<FinanceCategory, string> = {
  licences: "Licences",
  infrastructure: "Infrastructure",
  vendor: "Vendor",
  travel: "Travel",
  other: "Other",
  adjustment: "Adjustment",
};

/** The approved budget and labour rate of one project. Money is integer minor units. */
export interface ProjectBudgetDTO {
  projectId: number;
  currency: string;
  budgetMinor: number;
  ratePerPointMinor: number;
  note: string;
  updatedByName: string;
  updatedAt: string | null;
}

/** One append-only ledger row. `amountMinor` is signed; credits are adjustments. */
export interface FinanceEntryDTO {
  id: number;
  projectId: number;
  category: FinanceCategory;
  description: string;
  amountMinor: number;
  incurredOn: string;
  createdByName: string;
  createdAt: string;
}

export const REVENUE_STREAMS = ["licences", "subscriptions", "services", "support", "other", "adjustment"] as const;

export type RevenueStream = (typeof REVENUE_STREAMS)[number];

export const REVENUE_STREAM_LABEL: Record<RevenueStream, string> = {
  licences: "Licences",
  subscriptions: "Subscriptions",
  services: "Services",
  support: "Support",
  other: "Other",
  adjustment: "Adjustment",
};

/** One append-only revenue row. `amountMinor` is signed; reversals are adjustments. */
export interface RevenueEntryDTO {
  id: number;
  projectId: number;
  stream: RevenueStream;
  description: string;
  amountMinor: number;
  recognisedOn: string;
  createdByName: string;
  createdAt: string;
}

export type FinanceProjectHealth = "on_track" | "at_risk" | "off_track" | "done";

/** Everything the finance page derives for one project, all from stored records. */
export interface FinanceProjectLineDTO {
  projectId: number;
  code: string;
  name: string;
  archived: boolean;
  health: FinanceProjectHealth;
  progress: number;
  leadName: string;
  currency: string;
  budgetMinor: number;
  ratePerPointMinor: number;
  /** Story points delivered per the recorded sprints. */
  deliveredPoints: number;
  /** Points still open in the live sprint (or on the board when no sprint is recorded). */
  remainingPoints: number;
  labourSpentMinor: number;
  ledgerSpentMinor: number;
  actualSpentMinor: number;
  /** Labour cost of work committed but not delivered. */
  committedSpendMinor: number;
  varianceMinor: number;
  burnPct: number;
  /** Total actual spend per delivered point; null when nothing has been delivered. */
  costPerPointMinor: number | null;
  hasBudget: boolean;
  hasRate: boolean;
  /** True when the project has no recorded sprint, so delivery-based figures are partial. */
  noSprintRecord: boolean;
}

export interface FinanceTotalsDTO {
  currency: string;
  budgetMinor: number;
  labourSpentMinor: number;
  ledgerSpentMinor: number;
  actualSpentMinor: number;
  committedSpendMinor: number;
  varianceMinor: number;
  burnPct: number;
  overBudget: number;
  withoutBudget: number;
  deliveredPoints: number;
}

export interface FinanceReportDTO {
  currency: string;
  /** `all` for the C-suite rollup, `own` when a manager only sees their own projects. */
  scope: "all" | "own";
  lines: FinanceProjectLineDTO[];
  totals: FinanceTotalsDTO;
  entries: FinanceEntryDTO[];
}

export type FinanceView = "ceo" | "cfo" | "cto" | "manager";
