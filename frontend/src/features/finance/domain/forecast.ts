/** Scope-aware forecast projection and page-facing DTOs. */
import { REVENUE_STREAM_LABEL, type RevenueStream } from "./types";
import {
  FORECAST_HORIZON_MONTHS,
  addMonths,
  monthKeyOf,
  monthToDate,
  monthlyBuckets,
  trendForecast,
} from "./forecast-series";
import type { ConfidenceLabel, TrendForecast } from "./forecast-series";
import { yearOverYear } from "./forecast-year-over-year";
import type { YearOverYear } from "./forecast-year-over-year";

/* ---------- the page-facing DTOs ---------- */

export interface ForecastMonthRow {
  /** YYYY-MM. */
  month: string;
  kind: "actual" | "current" | "forecast";
  /** Actual for complete months; month-to-date total for the current month; null later. */
  revenueActualMinor: number | null;
  revenueEntries: number;
  revenueLowMinor: number | null;
  revenueHighMinor: number | null;
  revenueConfidence: number | null;
  revenueConfidenceLabel: ConfidenceLabel | null;
  revenueKind: TrendForecast["kind"];
  costActualMinor: number | null;
  costEntries: number;
  costLowMinor: number | null;
  costHighMinor: number | null;
  costConfidence: number | null;
  costConfidenceLabel: ConfidenceLabel | null;
  costKind: TrendForecast["kind"];
}

export interface StreamForecast {
  stream: string;
  label: string;
  forecast: TrendForecast;
}

export interface ProjectForecast {
  projectId: number;
  revenue: TrendForecast;
  cost: TrendForecast;
  yearOverYear: YearOverYear;
  /** Every stream that carries at least one recorded row, most history first. */
  streams: StreamForecast[];
}

export interface FinanceForecast {
  today: string;
  horizonMonths: number;
  currency: "IDR";
  portfolio: {
    revenue: TrendForecast;
    cost: TrendForecast;
    yearOverYear: YearOverYear;
    /** Six complete months back, the in-progress month, then the horizon forward. */
    months: ForecastMonthRow[];
  };
  projects: ProjectForecast[];
}

export interface ForecastSourceEntry {
  projectId: number;
  amountMinor: number;
  /** The YYYY-MM-DD column on the source ledger (`recognised_on` / `incurred_on`). */
  date: string;
  stream?: string | null;
}

/**
 * Builds the full forecast for the visible scope: the portfolio aggregate, each project and
 * each recorded revenue stream. `today` is an ISO day passed in by the page — this function
 * never reads a clock. The scope is whatever the caller gives it (the page passes only the
 * projects the finance view may see), so a manager's forecast contains only their projects.
 */
export function buildFinanceForecast(input: {
  today: string;
  /** The projects the caller may see — every one appears, even with no records yet. */
  projects: { id: number }[];
  revenueEntries: ForecastSourceEntry[];
  costEntries: ForecastSourceEntry[];
}): FinanceForecast {
  const { today, projects } = input;
  const currentMonth = monthKeyOf(today);

  const portfolioRevenueBuckets = monthlyBuckets(
    input.revenueEntries.map((entry) => ({ date: entry.date, amountMinor: entry.amountMinor })),
    today,
  );
  const portfolioCostBuckets = monthlyBuckets(
    input.costEntries.map((entry) => ({ date: entry.date, amountMinor: entry.amountMinor })),
    today,
  );
  const portfolioRevenue = trendForecast(portfolioRevenueBuckets, today);
  const portfolioCost = trendForecast(portfolioCostBuckets, today);
  const portfolioYearOverYear = yearOverYear(portfolioRevenueBuckets, portfolioRevenue, today);

  /* ---- month rows: 6 back, the in-progress month, 5 forward (horizon is 6 ahead) ---- */
  const revenueByMonth = new Map((portfolioRevenueBuckets ?? []).map((bucket) => [bucket.month, bucket]));
  const costByMonth = new Map((portfolioCostBuckets ?? []).map((bucket) => [bucket.month, bucket]));
  const revenueMonthToDate = monthToDate(
    input.revenueEntries.map((entry) => ({ date: entry.date, amountMinor: entry.amountMinor })),
    today,
  );
  const costMonthToDate = monthToDate(
    input.costEntries.map((entry) => ({ date: entry.date, amountMinor: entry.amountMinor })),
    today,
  );
  const revenueWindowStart = portfolioRevenueBuckets?.[0]?.month ?? null;
  const costWindowStart = portfolioCostBuckets?.[0]?.month ?? null;
  const months: ForecastMonthRow[] = [];
  for (let offset = -6; offset < FORECAST_HORIZON_MONTHS - 1; offset += 1) {
    const month = addMonths(currentMonth, offset);
    const isCurrent = month === currentMonth;
    const isComplete = month < currentMonth;
    const revenueForecast = portfolioRevenue.points.find((point) => point.month === month) ?? null;
    const costForecast = portfolioCost.points.find((point) => point.month === month) ?? null;
    const revenueBucket = revenueByMonth.get(month) ?? null;
    const costBucket = costByMonth.get(month) ?? null;
    months.push({
      month,
      kind: isCurrent ? "current" : isComplete ? "actual" : "forecast",
      revenueActualMinor: isComplete ? (revenueWindowStart && month >= revenueWindowStart ? revenueBucket?.totalMinor ?? 0 : null) : isCurrent ? (revenueMonthToDate.count > 0 ? revenueMonthToDate.totalMinor : null) : null,
      revenueEntries: isComplete ? revenueBucket?.count ?? 0 : isCurrent ? revenueMonthToDate.count : 0,
      revenueLowMinor: revenueForecast?.lowMinor ?? null,
      revenueHighMinor: revenueForecast?.highMinor ?? null,
      revenueConfidence: revenueForecast ? portfolioRevenue.confidence : null,
      revenueConfidenceLabel: revenueForecast ? portfolioRevenue.confidenceLabel : null,
      revenueKind: portfolioRevenue.kind,
      costActualMinor: isComplete ? (costWindowStart && month >= costWindowStart ? costBucket?.totalMinor ?? 0 : null) : isCurrent ? (costMonthToDate.count > 0 ? costMonthToDate.totalMinor : null) : null,
      costEntries: isComplete ? costBucket?.count ?? 0 : isCurrent ? costMonthToDate.count : 0,
      costLowMinor: costForecast?.lowMinor ?? null,
      costHighMinor: costForecast?.highMinor ?? null,
      costConfidence: costForecast ? portfolioCost.confidence : null,
      costConfidenceLabel: costForecast ? portfolioCost.confidenceLabel : null,
      costKind: portfolioCost.kind,
    });
  }

  /* ---- per project ---- */
  const projectForecasts: ProjectForecast[] = projects.map((project) => {
    const projectRevenue = input.revenueEntries.filter((entry) => entry.projectId === project.id);
    const projectCost = input.costEntries.filter((entry) => entry.projectId === project.id);
    const projectRevenueBuckets = monthlyBuckets(projectRevenue.map((entry) => ({ date: entry.date, amountMinor: entry.amountMinor })), today);
    const projectCostBuckets = monthlyBuckets(projectCost.map((entry) => ({ date: entry.date, amountMinor: entry.amountMinor })), today);
    const revenue = trendForecast(projectRevenueBuckets, today);
    const cost = trendForecast(projectCostBuckets, today);
    const projectYearOverYear = yearOverYear(projectRevenueBuckets, revenue, today);

    const streamKeys = [...new Set(projectRevenue.map((entry) => entry.stream ?? "other"))].sort();
    const streams: StreamForecast[] = streamKeys
      .map((stream) => {
        const streamEntries = projectRevenue.filter((entry) => (entry.stream ?? "other") === stream);
        const streamBuckets = monthlyBuckets(streamEntries.map((entry) => ({ date: entry.date, amountMinor: entry.amountMinor })), today);
        return { stream, label: REVENUE_STREAM_LABEL[stream as RevenueStream] ?? stream, forecast: trendForecast(streamBuckets, today) };
      })
      .sort((a, b) => b.forecast.recordedMonths - a.forecast.recordedMonths || a.stream.localeCompare(b.stream));

    return { projectId: project.id, revenue, cost, yearOverYear: projectYearOverYear, streams };
  });

  return {
    today,
    horizonMonths: FORECAST_HORIZON_MONTHS,
    currency: "IDR",
    portfolio: { revenue: portfolioRevenue, cost: portfolioCost, yearOverYear: portfolioYearOverYear, months },
    projects: projectForecasts,
  };
}

/** `+12.5%` / `−3.0%` — one decimal, always signed. Used for YoY cells. */
export function formatSignedPct(value: number): string {
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}${Math.abs(value).toFixed(1)}%`;
}
