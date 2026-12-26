import {
  agents,
  financeEntries,
  projectBudgets,
  projects,
  revenueEntries,
  tasks,
} from "@/platform/db/schema/index";
import { db } from "@/platform/db/client";
import { DAY, isCleanEnterpriseMode } from "@/platform/db/seed/core";

let finance: Promise<void> | null = null;

/**
 * Gives the demo workspace a budget and two cost rows per project, so the finance page has
 * something real to show on a fresh install. Idempotent twice over: a project that already
 * has a budget row keeps it, and a project that already has ledger rows gets no more.
 *
 * The numbers are derived from the project's own committed points and a fixed demo rate —
 * they are stored records, not estimates computed at render time.
 */
export async function ensureFinanceSeed(): Promise<void> {
  if (await isCleanEnterpriseMode()) return;
  if (!finance) {
    finance = backfillFinance().catch((err) => {
      finance = null;
      throw err;
    });
  }
  return finance;
}

const DEMO_RATE_MINOR = 750_000;
const roundTo = (value: number, step: number) => Math.round(value / step) * step;

async function backfillFinance(): Promise<void> {
  const [projectRows, taskRows, budgetRows, entryRows, people] = await Promise.all([
    db.select({ id: projects.id, name: projects.name }).from(projects),
    db.select({ projectId: tasks.projectId, points: tasks.points }).from(tasks),
    db.select({ projectId: projectBudgets.projectId }).from(projectBudgets),
    db.select({ projectId: financeEntries.projectId }).from(financeEntries),
    db.select({ id: agents.id, rank: agents.rank, isOwner: agents.isOwner }).from(agents),
  ]);
  if (!projectRows.length) return;

  const funded = new Set(budgetRows.map((row) => row.projectId));
  const booked = new Set(entryRows.map((row) => row.projectId));
  const cfo = people.find((person) => person.rank === "cfo") ?? people.find((person) => person.isOwner) ?? null;
  const now = new Date();
  const daysAgo = (days: number) => new Date(now.getTime() - days * DAY).toISOString().slice(0, 10);

  for (const project of projectRows) {
    const points = taskRows
      .filter((row) => row.projectId === project.id)
      .reduce((sum, row) => sum + row.points, 0);
    const budgetMinor = Math.max(50_000_000, roundTo(Math.max(1, points) * DEMO_RATE_MINOR * 1.5, 5_000_000));

    if (!funded.has(project.id)) {
      await db
        .insert(projectBudgets)
        .values({
          projectId: project.id,
          budgetMinor,
          ratePerPointMinor: DEMO_RATE_MINOR,
          currency: "IDR",
          note: "Approved in the quarterly plan.",
          updatedById: cfo?.id ?? null,
        })
        .onConflictDoNothing();
    }

    if (booked.has(project.id)) continue;
    await db.insert(financeEntries).values([
      {
        projectId: project.id,
        category: "licences",
        description: `Tooling and model licences for ${project.name}`,
        amountMinor: roundTo(budgetMinor * 0.04, 100_000),
        incurredOn: daysAgo(34),
        createdById: cfo?.id ?? null,
      },
      {
        projectId: project.id,
        category: "infrastructure",
        description: "Cloud hosting and environments",
        amountMinor: roundTo(budgetMinor * 0.025, 100_000),
        incurredOn: daysAgo(9),
        createdById: cfo?.id ?? null,
      },
    ]);
  }
}

/* ---------- forecast backfill ---------- */

let forecastSeed: Promise<void> | null = null;

/**
 * Gives the demo workspace enough history to forecast against: two streams of monthly
 * revenue per project (three for even-numbered projects) across the last thirty complete
 * months, plus — for any month a project has no ledger row at all — one clearly-labelled
 * demo cost row. Every row carries "Demo seed ·" in its description, is dated in the past
 * (day-of-month jittered deterministically) and is inserted only when absent, so a fresh
 * install can show year-over-year and a re-run changes nothing. Months that already carry
 * ledger rows are left alone.
 *
 * The amounts are a fixed seasonal curve scaled by a gentle monthly growth trend and a
 * deterministic per-row jitter — stored records, not render-time estimates.
 */
export async function ensureForecastSeed(): Promise<void> {
  if (await isCleanEnterpriseMode()) return;
  if (!forecastSeed) {
    forecastSeed = backfillForecast().catch((err) => {
      forecastSeed = null;
      throw err;
    });
  }
  return forecastSeed;
}

const DEMO_SEASONAL = [0.82, 0.88, 0.95, 1.0, 1.06, 1.12, 1.08, 1.02, 0.97, 1.04, 1.1, 0.92]; // Jan … Dec
const DEMO_HISTORY_MONTHS = 30;

/** FNV-1a, normalised to [0, 1). Same key, same number — forever. */
const hash01 = (key: string): number => {
  let h = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
};

const monthKey = (date: Date): string =>
  `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;

/** The last DEMO_HISTORY_MONTHS complete months, oldest first. The month of `now` is excluded. */
function completeMonthsWindow(now: Date): { key: string; year: number; monthIndex: number; longLabel: string }[] {
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)); // last complete month
  const months: { key: string; year: number; monthIndex: number; longLabel: string }[] = [];
  for (let i = DEMO_HISTORY_MONTHS - 1; i >= 0; i -= 1) {
    const date = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - i, 1));
    months.push({
      key: monthKey(date),
      year: date.getUTCFullYear(),
      monthIndex: date.getUTCMonth(),
      longLabel: date.toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }),
    });
  }
  return months;
}

const REVENUE_BASE: Record<string, (projectId: number) => number> = {
  licences: (id) => 14_000_000 + id * 3_000_000,
  subscriptions: (id) => 5_000_000 + id * 1_200_000,
  services: (id) => 8_000_000 + id * 1_800_000,
};
const REVENUE_SEASON_OFFSET: Record<string, number> = { licences: 0, services: 5, subscriptions: 9 };
const COST_BASE = (projectId: number) => 6_500_000 + projectId * 1_500_000;
const COST_CATEGORIES = ["infrastructure", "licences", "vendor"] as const;

async function backfillForecast(): Promise<void> {
  const [projectRows, revenueRows, ledgerRows, people] = await Promise.all([
    db.select({ id: projects.id, name: projects.name }).from(projects),
    db.select({ projectId: revenueEntries.projectId }).from(revenueEntries),
    db.select({ projectId: financeEntries.projectId, incurredOn: financeEntries.incurredOn }).from(financeEntries),
    db.select({ id: agents.id, name: agents.name, rank: agents.rank, isOwner: agents.isOwner }).from(agents),
  ]);
  if (!projectRows.length) return;

  const projectsWithRevenue = new Set(revenueRows.map((row) => row.projectId));
  const monthsWithLedger = new Set(ledgerRows.map((row) => `${row.projectId}:${row.incurredOn.slice(0, 7)}`));
  const cfo = people.find((person) => person.rank === "cfo") ?? people.find((person) => person.isOwner) ?? null;
  const actorId = cfo?.id ?? null;
  const actorName = cfo?.name ?? "";
  const months = completeMonthsWindow(new Date());

  for (const project of projectRows) {
    /* Revenue: one row per stream per complete month, only when the project has none at all. */
    if (!projectsWithRevenue.has(project.id)) {
      const streams = project.id % 2 === 0 ? ["licences", "services", "subscriptions"] : ["licences", "services"];
      const values: (typeof revenueEntries.$inferInsert)[] = [];
      months.forEach((month, t) => {
        const growth = 1 + 0.014 * t; // a gentle, permanent-looking rise across the window
        for (const stream of streams) {
          const season = DEMO_SEASONAL[(month.monthIndex + REVENUE_SEASON_OFFSET[stream]) % 12];
          const jitter = 0.82 + 0.36 * hash01(`rev:${project.id}:${stream}:${month.key}`);
          const amountMinor = Math.max(900_000, roundTo(REVENUE_BASE[stream](project.id) * season * growth * jitter, 100_000));
          const day = 9 + Math.floor(hash01(`rev-day:${project.id}:${stream}:${month.key}`) * 13); // 9 … 21
          const recognisedOn = `${month.key}-${String(day).padStart(2, "0")}`;
          values.push({
            projectId: project.id,
            stream,
            description: `Demo seed · ${stream} revenue — ${month.longLabel}`,
            amountMinor,
            recognisedOn,
            createdById: actorId,
            createdByName: actorName,
            createdAt: new Date(Date.UTC(month.year, month.monthIndex, day, 12)),
          });
        }
      });
      if (values.length) await db.insert(revenueEntries).values(values);
    }

    /* Cost: one row per complete month that has no ledger row for this project. */
    const costValues: (typeof financeEntries.$inferInsert)[] = [];
    months.forEach((month, t) => {
      if (monthsWithLedger.has(`${project.id}:${month.key}`)) return;
      const growth = 1 + 0.014 * t;
      const season = DEMO_SEASONAL[(month.monthIndex + 5) % 12];
      const jitter = 0.8 + 0.4 * hash01(`cost:${project.id}:${month.key}`);
      const amountMinor = Math.max(700_000, roundTo(COST_BASE(project.id) * season * growth * jitter, 100_000));
      const day = 5 + Math.floor(hash01(`cost-day:${project.id}:${month.key}`) * 11); // 5 … 15
      const incurredOn = `${month.key}-${String(day).padStart(2, "0")}`;
      const category = COST_CATEGORIES[t % COST_CATEGORIES.length];
      costValues.push({
        projectId: project.id,
        category,
        description: `Demo seed · ${category} for ${project.name} — ${month.longLabel}`,
        amountMinor,
        incurredOn,
        createdById: actorId,
        createdByName: actorName,
        createdAt: new Date(Date.UTC(month.year, month.monthIndex, day, 12)),
      });
    });
    if (costValues.length) await db.insert(financeEntries).values(costValues);
  }
}



/** Internal memo resets; the public reset lives in `./index`. */
export function resetFinanceMemo(): void {
  finance = null;
}

export function resetForecastMemo(): void {
  forecastSeed = null;
}
