"use client";

import Link from "next/link";
import { Bullets, Key, Section } from "./guide-shared";

export function GuideForecastSection() {
  return (
    <Section id="forecast" eyebrow="Projection" title="The finance forecast, and how to reproduce it by hand">
      <p>
        <code className="font-mono text-[12px]">src/features/finance/domain/forecast.ts</code> assembles the scoped monthly revenue and cost projection for{" "}
        <Link href="/finance" className="font-semibold text-mint-800 hover:underline">/finance</Link> using the recorded
        ledgers — <code className="font-mono text-[12px]">revenue_entries</code> for revenue and{" "}
        <code className="font-mono text-[12px]">finance_entries</code> for cost. Like the delivery projection it is pure and
        deterministic — the same records and the same day always give the same answer — and it is scoped to exactly the
        projects the current view may see, so a manager&apos;s forecast contains only their own projects. It never reads a
        sprint, task or phase; <code className="font-mono text-[12px]">src/lib/risk.ts</code> never reads a rupiah. The two
        projections share no module and never feed each other.
      </p>
      <Bullets
        items={[
          <>
            <Key>1 · Monthly buckets.</Key> Sum the ledger rows per calendar month — by{" "}
            <code className="font-mono text-[12px]">recognised_on</code> for revenue,{" "}
            <code className="font-mono text-[12px]">incurred_on</code> for cost — from the first recorded month to the last
            <em> complete</em> month, zero-filling silent months, capped at 36 months of window. The calendar month of today
            is still in progress, so it is excluded from the regression and shown month-to-date instead.
          </>,
          <>
            <Key>2 · The trend.</Key> Ordinary least-squares over the complete months. With x = 0…n−1 and y = the monthly
            totals: <code className="font-mono text-[12px]">slope = (n·Σxy − Σx·Σy) / (n·Σx² − (Σx)²)</code>,{" "}
            <code className="font-mono text-[12px]">intercept = (Σy − slope·Σx) / n</code>. The forecast extends the line
            forward, starting with the in-progress month, for six months.
          </>,
          <>
            <Key>3 · The range.</Key> For each forecast month x, point = intercept + slope·x; the residuals are{" "}
            <code className="font-mono text-[12px]">eᵢ = yᵢ − (intercept + slope·xᵢ)</code> and{" "}
            <code className="font-mono text-[12px]">σ = √(Σeᵢ² / (n−1))</code> (sample, not population). The range shown is
            <strong> point ± 1σ</strong>, floored at zero — a conservative end and an optimistic end, never a single figure.
            Worked toy series: y = 100, 128, 141, 175 (n = 4) → slope = (4·935 − 6·544)/(4·14 − 36) = 23.8; intercept =
            (544 − 23.8·6)/4 = 100.3; the fifth month projects 100.3 + 23.8·4 = 195.5, with σ = √(Σeᵢ²/(4−1)) ≈ 4.96, so the
            range is ≈ 190.5 – 200.5 — in the unit of the series.
          </>,
          <>
            <Key>4 · Insufficient record.</Key> Fewer than three months with at least one recorded row (an adjustment row
            counts as a record) reports <em>insufficient record</em> and projects nothing — for the portfolio, for a project,
            or for one stream. Silent months inside the window are real zeros; months before the first record are excluded.
          </>,
          <>
            <Key>5 · Confidence.</Key>{" "}
            <code className="font-mono text-[12px]">min(50, 2 × recorded months) + max(0, 50 − 100 × σ/|mean|)</code>,
            capped at 45 when fewer than six recorded (or total window) months exist. Below 45 reads{" "}
            <em>thin</em>, below 70 <em>fair</em>, otherwise <em>good</em> — the same labels, and the same honesty, as the
            delivery projection. A flat series reads near 100; a collapsing series earns almost no stability points.
          </>,
          <>
            <Key>6 · Year over year.</Key> Calendar year, same calendar month — the demo year is Jan–Dec 2026 vs 2025.
            Months already recorded compare <strong>actual vs actual</strong> (Δ% = (current − prior) / |prior|, one decimal).
            Months the year has not reached compare the forecast against last year&apos;s actual: the page shows the month as
            a range, and the delta as a range of percentage-point deltas
            (<code className="font-mono text-[12px]">(low − prior)/|prior| … (high − prior)/|prior|</code>). The projected
            full year = recorded months to date + the projected remainder — always a range, never one number.
          </>,
          <>
            <Key>Never a recorded fact.</Key> Forecast cells are tagged <em>Forecast</em>, carry the ±1σ band and the
            confidence next to the figures, and are visually distinct from actuals on the same table. The model may
            narrate a forecast exactly as computed — quoting its range and confidence — and the prompt forbids inventing an
            amount, a growth rate, a month or a confidence; with no forecast on file the answer is{" "}
            <em>insufficient record</em>, not a plausible number.
          </>,
          <>
            <Key>The in-progress month.</Key> The current month renders as month-to-date (actual-to-date labelled as such)
            plus its full-month forecast range, and is excluded from the regression. Its YoY compares projected vs the
            prior year&apos;s actual, like any other unreached month.
          </>,
        ]}
      />
      <p className="rounded-xl bg-paper px-3 py-2 text-[12px] text-ink-2">
        The seeded history is demo data — thirty complete labelled months per project — so YoY can be demonstrated on a
        fresh install. Real workspaces replace it with actual <code className="font-mono text-[12px]">revenue_entries</code> rows;
        nothing about the method depends on the seed.
      </p>
    </Section>
  );
}

export function GuideProvidersSection() {
  return (
    <Section id="providers" eyebrow="Security" title="Provider request shaping">
      <Bullets
        items={[
          <>
            <Key>Keys stay server-side.</Key> API keys are environment variables. The browser only receives whether each
            numeric slot is configured; neither key values nor environment-variable names are sent in workspace DTOs.
          </>,
          <>
            <Key>Extra keys are slots.</Key> A model selects a primary or alternate slot by a numeric index; if that slot is empty,
            the provider&apos;s primary key is used. The environment-variable mapping stays in the server-only provider layer.
          </>,
          <>
            <Key>Custom headers.</Key> Per model, with three value modes. Credential headers and body framing (authorization,
            content-type, x-api-key and friends) are reserved and rejected. A configured header wins over the integration
            default.
          </>,
          <>
            <Key>User-Agent precedence.</Key> Per-model override, then the workspace default, then <code className="font-mono text-[12px]">rimora/1.0</code>.
            Line breaks and non-token characters are rejected.
          </>,
          <>
            <Key>No secrets in logs.</Key> Provider failures log the provider and model id, never the key or headers.
          </>,
        ]}
      />
    </Section>
  );
}

export function GuideDataSection() {
  return (
    <Section id="data" eyebrow="Operations" title="Data, migrations and guardrails">
      <Bullets
        items={[
          <>
            <Key>Storage.</Key> SQLite by default (<code className="font-mono text-[12px]">file:./rimora.db</code>); set{" "}
            <code className="font-mono text-[12px]">TURSO_DATABASE_URL</code> and <code className="font-mono text-[12px]">TURSO_AUTH_TOKEN</code>{" "}
            for libSQL. Schema in <code className="font-mono text-[12px]">src/db/schema.ts</code>, SQL migrations in{" "}
            <code className="font-mono text-[12px]">drizzle/</code>, demo records and backfills in{" "}
            <code className="font-mono text-[12px]">src/db/seed.ts</code>.
          </>,
          <>
            <Key>Schema changes</Key> are a Drizzle edit plus a generated, checked-in migration. The supported dialect is
            SQLite/libSQL — avoid PostgreSQL-only SQL.
          </>,
          <>
            <Key>Validation lives on the server.</Key> Project governance, meeting invitations, visitor check-in and staffing
            limits are re-checked in server actions or route handlers, never only in the UI.
          </>,
          <>
            <Key>Archive, don&apos;t delete.</Key> Project records and their history stay on file when a project leaves the
            board, and audit retention only marks rows it hides — it has no delete path.
          </>,
          <>
            <Key>Shared staff authentication.</Key> In normal mode, staff pages, actions and APIs require a revocable session backed by a password hash; role/view cookies remain simulation controls, not identity. The one shared login is linked to the owner-CEO and does not distinguish individual people. The explicit <code className="font-mono text-[12px]">AUTH_DISABLED=1</code> bypass works only outside production, is off by default, creates no session or user identity, and displays a persistent advisory banner; specified clean-start and retention writes refuse, and body capture can only be turned off. Guest passes are separate and grant only the restricted tour. Use a stable <code className="font-mono text-[12px]">GUEST_GRANT_SECRET</code> (32+ random characters) in production.
          </>,
        ]}
      />
      <div className="rounded-xl bg-ink p-3 font-mono text-[11px] leading-relaxed text-mint-100">
        <p>npm run dev &nbsp;· development app</p>
        <p>npm run typecheck &nbsp;· TypeScript</p>
        <p>npm run lint &nbsp;· ESLint</p>
        <p>npm run build &nbsp;· production build</p>
        <p>npm run db:generate &nbsp;· generate a migration</p>
        <p>npm run db:migrate &nbsp;· apply pending migrations</p>
      </div>
    </Section>
  );
}
