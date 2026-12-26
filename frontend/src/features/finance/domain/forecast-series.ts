/** Pure month bucketing and trend fitting for IDR finance ledgers. */
import { formatMoney } from "./finance";

export const FORECAST_HORIZON_MONTHS = 6;
/** Months before anything is projected at all. */
export const MIN_HISTORY_MONTHS = 3;
/** Cap on the regression window so a decades-long ledger cannot dilute recent signal. */
export const MAX_WINDOW_MONTHS = 36;

const MONTH_KEY = /^(\d{4})-(\d{2})$/;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const round1 = (value: number) => Math.round(value * 10) / 10;

export const isMonthKey = (value: string): boolean => {
  const match = MONTH_KEY.exec(value);
  if (!match) return false;
  const month = Number(match[2]);
  return month >= 1 && month <= 12;
};

export const monthKeyOf = (isoDay: string): string => isoDay.slice(0, 7);

export function addMonths(month: string, delta: number): string {
  const match = MONTH_KEY.exec(month);
  if (!match) throw new Error(`Not a month: ${month}`);
  const total = Number(match[1]) * 12 + (Number(match[2]) - 1) + delta;
  const year = Math.floor(total / 12);
  const monthIndex = ((total % 12) + 12) % 12;
  return `${String(year).padStart(4, "0")}-${String(monthIndex + 1).padStart(2, "0")}`;
}

/** Inclusive, ascending, continuous list of months from `from` to `to`. */
export function monthsBetween(from: string, to: string): string[] {
  const months: string[] = [];
  for (let cursor = from; cursor <= to; cursor = addMonths(cursor, 1)) months.push(cursor);
  return months;
}

/** `2026-11-14` → the month before, `2026-10`. Complete months only, ever. */
export const lastCompleteMonth = (today: string): string => addMonths(monthKeyOf(today), -1);

export interface MonthBucket {
  /** YYYY-MM. */
  month: string;
  /** Signed sum of the recorded amounts in that month, integer minor units. */
  totalMinor: number;
  /** How many rows landed in that month — an adjustment row counts as a record. */
  count: number;
}

/**
 * Buckets a ledger into continuous months from its first record to the last *complete*
 * month, zero-filled between recorded months and capped at MAX_WINDOW_MONTHS. The month of
 * `today` is excluded (in progress). Returns null when the ledger has no parseable row at
 * all, or a series that exists only in the current month.
 */
export function monthlyBuckets(entries: { date: string; amountMinor: number }[], today: string): MonthBucket[] | null {
  const completeEnd = lastCompleteMonth(today);
  let min: string | null = null;
  for (const entry of entries) {
    const month = monthKeyOf(entry.date);
    if (!isMonthKey(month)) continue;
    if (min === null || month < min) min = month;
  }
  if (min === null) return null;
  if (min > completeEnd) return [];
  const months = monthsBetween(min, completeEnd).slice(-MAX_WINDOW_MONTHS);
  const totals = new Map<string, { total: number; count: number }>();
  for (const entry of entries) {
    const month = monthKeyOf(entry.date);
    if (!totals.has(month)) totals.set(month, { total: 0, count: 0 });
    const bucket = totals.get(month)!;
    bucket.total += entry.amountMinor;
    bucket.count += 1;
  }
  return months.map((month) => ({
    month,
    totalMinor: totals.get(month)?.total ?? 0,
    count: totals.get(month)?.count ?? 0,
  }));
}

/** Sum of the rows in one calendar month — the current month, for the month-to-date line. */
export function monthToDate(entries: { date: string; amountMinor: number }[], today: string): { totalMinor: number; count: number } {
  const current = monthKeyOf(today);
  let total = 0;
  let count = 0;
  for (const entry of entries) {
    if (monthKeyOf(entry.date) !== current) continue;
    total += entry.amountMinor;
    count += 1;
  }
  return { totalMinor: total, count };
}

export interface ForecastPoint {
  /** YYYY-MM — the first point is the calendar month of `today`. */
  month: string;
  /** Least-squares trend value, rounded to whole minor units. Shown only inside a range. */
  pointMinor: number;
  lowMinor: number;
  highMinor: number;
}

export type ConfidenceLabel = "thin" | "fair" | "good";

export interface TrendForecast {
  /** `insufficient` projects nothing; `points` is empty in that case. */
  kind: "projected" | "insufficient";
  /** Why a projection is impossible, in words. Empty when projected. */
  reason: string;
  /** Months with at least one recorded row, inside the regression window. */
  recordedMonths: number;
  /** Complete months the regression ran over. */
  windowMonths: number;
  /** Rounded mean of the window totals — an input, never a projection. */
  meanMinor: number;
  /** Least-squares slope, whole minor units per month. */
  slopePerMonthMinor: number;
  /** Sample standard deviation of the residuals, whole minor units. */
  residualStdDevMinor: number;
  direction: "rising" | "flat" | "falling";
  /** 0–100. Drops with thin or volatile history; see the module header. */
  confidence: number;
  confidenceLabel: ConfidenceLabel;
  points: ForecastPoint[];
  /** One-line arithmetic summary, repeated verbatim by the UI and the guide. */
  method: string;
  /** The inputs behind every figure above, in words. */
  inputs: string;
}

const INSUFFICIENT = (reason: string, recordedMonths: number, windowMonths: number): TrendForecast => ({
  kind: "insufficient",
  reason,
  recordedMonths,
  windowMonths,
  meanMinor: 0,
  slopePerMonthMinor: 0,
  residualStdDevMinor: 0,
  direction: "flat",
  confidence: 0,
  confidenceLabel: "thin",
  points: [],
  method: "",
  inputs: "",
});

export const FORECAST_METHOD =
  "trend = least-squares over the complete recorded months (the in-progress month is excluded); " +
  "each forecast month is the line extended; range = trend ± 1σ (sample std-dev of the residuals); " +
  `fewer than ${MIN_HISTORY_MONTHS} recorded months in a series reports insufficient record and projects nothing.`;

/**
 * Projects a monthly series forward from `today`. `buckets` must come from
 * `monthlyBuckets(...)` (or be null when there is no record at all).
 */
export function trendForecast(buckets: MonthBucket[] | null, today: string): TrendForecast {
  if (buckets === null) return INSUFFICIENT("No recorded entry for this series yet.", 0, 0);
  const n = buckets.length;
  const recorded = buckets.filter((bucket) => bucket.count > 0).length;
  if (n === 0) {
    return INSUFFICIENT("Only in-progress months carry records so far — there is no complete month to fit a trend against.", recorded, 0);
  }
  if (recorded < MIN_HISTORY_MONTHS) {
    return INSUFFICIENT(
      `Only ${recorded} recorded month${recorded === 1 ? "" : "s"} of history — at least ${MIN_HISTORY_MONTHS} are required before anything is projected.`,
      recorded,
      n,
    );
  }

  const sumX = ((n - 1) * n) / 2;
  const sumX2 = ((n - 1) * n * (2 * n - 1)) / 6;
  let sumY = 0;
  let sumXY = 0;
  for (let i = 0; i < n; i += 1) {
    const y = buckets[i].totalMinor;
    sumY += y;
    sumXY += i * y;
  }
  const denominator = n * sumX2 - sumX * sumX;
  const slope = denominator === 0 ? 0 : (n * sumXY - sumX * sumY) / denominator;
  const intercept = (sumY - slope * sumX) / n;
  let sumSquaredResiduals = 0;
  for (let i = 0; i < n; i += 1) {
    const residual = buckets[i].totalMinor - (intercept + slope * i);
    sumSquaredResiduals += residual * residual;
  }
  const stddev = n > 1 ? Math.sqrt(sumSquaredResiduals / (n - 1)) : 0;

  const mean = sumY / n;
  const meanAbs = Math.abs(mean);
  const slopeRounded = Math.round(slope);
  const relativeSlope = meanAbs === 0 ? Math.sign(slope) : slope / meanAbs;
  const direction = relativeSlope > 0.02 ? "rising" : relativeSlope < -0.02 ? "falling" : "flat";

  /* ---- confidence: data depth (max 50) + stability (max 50), thin pools capped ---- */
  const depth = Math.min(50, recorded * 2);
  const stability = meanAbs === 0 ? (stddev === 0 ? 50 : 0) : clamp(50 - Math.round((stddev / meanAbs) * 100), 0, 50);
  let confidence = clamp(depth + stability, 0, 100);
  if (recorded < 6 || n < 6) confidence = Math.min(confidence, 45);
  const confidenceLabel: ConfidenceLabel = confidence >= 70 ? "good" : confidence >= 45 ? "fair" : "thin";

  const currentMonth = monthKeyOf(today);
  const points: ForecastPoint[] = [];
  for (let k = 0; k < FORECAST_HORIZON_MONTHS; k += 1) {
    const x = n + k;
    const raw = intercept + slope * x;
    const rounded = Math.round(raw);
    const low = Math.max(0, Math.round(raw - stddev));
    const high = Math.round(raw + stddev);
    points.push({
      month: addMonths(currentMonth, k),
      pointMinor: rounded,
      lowMinor: low,
      highMinor: Math.max(high, low),
    });
  }

  const meanMinor = Math.round(mean);
  const residualStdDevMinor = Math.round(stddev);
  const cvLabel = meanAbs === 0 ? "n/a" : `${round1((stddev / meanAbs) * 100)}% of mean`;
  return {
    kind: "projected",
    reason: "",
    recordedMonths: recorded,
    windowMonths: n,
    meanMinor,
    slopePerMonthMinor: slopeRounded,
    residualStdDevMinor,
    direction,
    confidence,
    confidenceLabel,
    points,
    method: FORECAST_METHOD,
    inputs:
      `${recorded} recorded of ${n} complete months since ${buckets[0].month} · mean ${formatMoney(meanMinor)} per month · ` +
      `slope ${slopeRounded >= 0 ? "+" : "−"}${Math.abs(slopeRounded).toLocaleString("id-ID")} rupiah/month · ` +
      `σ ${formatMoney(residualStdDevMinor)} (${cvLabel}) · ${direction}`,
  };
}
