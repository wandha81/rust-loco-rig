/** Calendar-year comparisons for the finance forecast. */
import { monthKeyOf } from "./forecast-series";
import type { ConfidenceLabel, ForecastPoint, MonthBucket, TrendForecast } from "./forecast-series";

/* ---------- year over year ---------- */

export interface YearOverYearMonth {
  /** YYYY-MM of the current-year month. */
  month: string;
  /** Same month last year, from the recorded window. Null when it is outside the record. */
  priorMinor: number | null;
  /** This year's figure for a complete month; null for months the year has not reached. */
  currentMinor: number | null;
  currentKind: "actual" | "projected" | "insufficient";
  /** The projection for the month, when it is not an actual. */
  forecast: ForecastPoint | null;
  /** Exact delta for actual months, one decimal; null otherwise. */
  yoyPct: number | null;
  /** Range of percentage-point deltas for projected months; null when not computable. */
  yoyRange: [number, number] | null;
  confidence: number | null;
  confidenceLabel: ConfidenceLabel | null;
}

export interface YearOverYear {
  year: number;
  priorYear: number;
  /** `insufficient` when there is no prior-year record and no forecast to lean on. */
  kind: "projected" | "insufficient";
  reason: string;
  months: YearOverYearMonth[];
  /** Full prior calendar year, when all twelve months are inside the recorded window. */
  priorTotalMinor: number | null;
  /** Complete months of `year` recorded so far (Jan…last complete month). */
  ytdActualMinor: number;
  ytdMonths: number;
  /** False when the window started after January, so the year-to-date misses months. */
  ytdComplete: boolean;
  /** `ytdActualMinor + Σ low` of the projected remainder; null when not projectable. */
  projectedYearLowMinor: number | null;
  projectedYearHighMinor: number | null;
  /** Range of full-year percentage-point deltas vs the prior calendar year. */
  projectedYearYoyRange: [number, number] | null;
  confidence: number | null;
  confidenceLabel: ConfidenceLabel | null;
}

const round1 = (value: number) => Math.round(value * 10) / 10;
const deltaPct = (current: number, prior: number): number => round1(((current - prior) / Math.abs(prior)) * 100);

/**
 * Calendar-year, same-month year-on-year comparison for `year` (defaults to the calendar
 * year of `today`). Actuals come from `buckets`; months the year has not completed come
 * from the forecast's own points, never from fresh arithmetic invented here.
 */
export function yearOverYear(buckets: MonthBucket[] | null, forecast: TrendForecast, today: string, year?: number): YearOverYear {
  const currentMonth = monthKeyOf(today);
  const targetYear = year ?? Number(currentMonth.slice(0, 4));
  const priorYear = targetYear - 1;
  const byMonth = new Map((buckets ?? []).map((bucket) => [bucket.month, bucket]));
  const windowStart = buckets && buckets.length ? buckets[0].month : null;
  const windowEnd = buckets && buckets.length ? buckets[buckets.length - 1].month : null;
  const inWindow = (month: string) => windowStart !== null && windowEnd !== null && month >= windowStart && month <= windowEnd;
  const recordedValue = (month: string) => (inWindow(month) ? byMonth.get(month)!.totalMinor : null);

  const months: YearOverYearMonth[] = [];
  let ytdActual = 0;
  let ytdMonths = 0;
  let ytdComplete = true;
  let projectedRemainderLow = 0;
  let projectedRemainderHigh = 0;
  let projectedRemainderCount = 0;
  let projectedRemainderKnown = true;

  for (let mm = 1; mm <= 12; mm += 1) {
    const currentKey = `${targetYear}-${String(mm).padStart(2, "0")}`;
    const priorKey = `${priorYear}-${String(mm).padStart(2, "0")}`;
    const priorMinor = recordedValue(priorKey);
    const isComplete = currentKey < currentMonth;

    if (isComplete) {
      const currentMinor = recordedValue(currentKey);
      if (currentMinor === null) ytdComplete = false;
      if (currentMinor !== null) {
        ytdActual += currentMinor;
        ytdMonths += 1;
      }
      months.push({
        month: currentKey,
        priorMinor,
        currentMinor,
        currentKind: "actual",
        forecast: null,
        yoyPct: currentMinor !== null && priorMinor !== null && priorMinor !== 0 ? deltaPct(currentMinor, priorMinor) : null,
        yoyRange: null,
        confidence: null,
        confidenceLabel: null,
      });
      continue;
    }

    const point = forecast.points.find((candidate) => candidate.month === currentKey) ?? null;
    const projected = point !== null && forecast.kind === "projected";
    if (projected) {
      projectedRemainderLow += point.lowMinor;
      projectedRemainderHigh += point.highMinor;
      projectedRemainderCount += 1;
    } else {
      projectedRemainderKnown = false;
    }
    months.push({
      month: currentKey,
      priorMinor,
      currentMinor: null,
      currentKind: projected ? "projected" : "insufficient",
      forecast: point,
      yoyPct: null,
      yoyRange:
        projected && point && priorMinor !== null && priorMinor !== 0
          ? [deltaPct(point.lowMinor, priorMinor), deltaPct(point.highMinor, priorMinor)]
          : null,
      confidence: projected ? forecast.confidence : null,
      confidenceLabel: projected ? forecast.confidenceLabel : null,
    });
  }

  const priorTotal = (() => {
    let total = 0;
    for (let mm = 1; mm <= 12; mm += 1) {
      const priorKey = `${priorYear}-${String(mm).padStart(2, "0")}`;
      if (!inWindow(priorKey)) return null;
      total += byMonth.get(priorKey)!.totalMinor;
    }
    return total;
  })();

  const projectedYearLowMinor = projectedRemainderKnown ? ytdActual + projectedRemainderLow : null;
  const projectedYearHighMinor = projectedRemainderKnown ? ytdActual + projectedRemainderHigh : null;
  const projectedYearYoyRange =
    projectedYearLowMinor !== null && projectedYearHighMinor !== null && priorTotal !== null && priorTotal !== 0
      ? ([deltaPct(projectedYearLowMinor, priorTotal), deltaPct(projectedYearHighMinor, priorTotal)] as [number, number])
      : null;

  const hasAnyActual = ytdMonths > 0;
  const hasProjection = projectedRemainderCount > 0 && forecast.kind === "projected";
  const kind: YearOverYear["kind"] = hasAnyActual || hasProjection ? "projected" : "insufficient";
  const reason =
    kind === "insufficient"
      ? priorTotal === null
        ? `No recorded history for ${priorYear} — there is nothing to compare against.`
        : "No recorded history for this year and no forecast could be fitted — insufficient record."
      : "";

  return {
    year: targetYear,
    priorYear,
    kind,
    reason,
    months,
    priorTotalMinor: priorTotal,
    ytdActualMinor: ytdActual,
    ytdMonths,
    ytdComplete,
    projectedYearLowMinor,
    projectedYearHighMinor,
    projectedYearYoyRange,
    confidence: hasProjection ? forecast.confidence : null,
    confidenceLabel: hasProjection ? forecast.confidenceLabel : null,
  };
}
