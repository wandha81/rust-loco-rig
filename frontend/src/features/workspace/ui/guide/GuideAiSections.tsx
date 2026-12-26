"use client";

import Link from "next/link";
import { Bullets, Key, Section } from "./guide-shared";

export function GuideAiCallsSection() {
  return (
    <Section id="ai-calls" eyebrow="AI harness" title="AI call observability">
      <p>
        <code className="font-mono text-[12px]">/ai-calls</code> lists every provider attempt the harness makes:
        success, HTTP error, timeout, an unreadable body, an empty reply, and the case where a model&apos;s key slot is
        empty and the request never leaves the building. Each attempt is one row in{" "}
        <code className="font-mono text-[12px]">ai_calls</code>, written by{" "}
        <code className="font-mono text-[12px]">recordAiCall</code> inside{" "}
        <code className="font-mono text-[12px]">src/features/telemetry/infrastructure/ai-calls.ts</code> at the shared{" "}
        <code className="font-mono text-[12px]">callProvider</code> boundary — so a new caller is covered by passing its
        workflow and actor, not by remembering to log. This is telemetry, not governance: it changes no reply, writes no
        inbox row, and is archived on its own mark.
      </p>
      <Bullets
        items={[
          <>
            <Key>The page never calls a provider.</Key> It only reads what was recorded, so a call is still diagnosable
            after the provider, the model or the key has changed underneath it.
          </>,
          <>
            <Key>Filters live in the URL.</Key> Dates, provider, model, workflow, bot, status and archived state are a
            plain GET form: the view is shareable, survives a reload, and narrows the history and the aggregate cards
            together. Anything the server does not recognise is dropped, not trusted.
          </>,
          <>
            <Key>One GROUP BY, never N+1.</Key> The cards group by provider, model and workflow with a single query over
            the same filter: calls, failures, provider-reported input/output/cache tokens, average latency and a{" "}
            <em>sampled</em> p95 (at most 200 latencies per group, and the page says so).
          </>,
          <>
            <Key>Tokens are provider-reported; sizes are estimates.</Key> A call whose provider returned no usage says{" "}
            <em>no usage reported</em> and is never given a zero or a guess. The prompt-component character counts on a
            detail are labelled estimates and never become a token figure. There is no cost or pricing estimate here.
          </>,
          <>
            <Key>Headers arrive redacted.</Key> Credential names are always{" "}
            <code className="font-mono text-[12px]">[redacted]</code>; request values survive only on a short allowlist
            and response values only for content type, request id, date, server and rate-limit headers. Key-slot names
            and raw provider error text are never stored, so they cannot be rendered.
          </>,
          <>
            <Key>Bodies are opt-in.</Key> Body capture is off by default. In normal mode, when the owner-CEO enables it, each stored body is
            capped by <code className="font-mono text-[12px]">maxBodyChars</code> (0–1,000,000, default 262,144) and any cut
            is marked <em>Truncated at capture</em>. The request hash and byte sizes are recorded either way, so a call
            stays identifiable without its content. Captured text lives in private UTF-8 .dat files under{" "}
            <code className="font-mono text-[12px]">AI_CALL_BLOB_ROOT</code> (default &lt;cwd&gt;/data, Docker /data);
            the row stores a root-relative path, and the server loads the file only for call detail. Legacy inline bodies
            remain readable. Keep the root outside TOOLSPACE_ROOT and public/, and back it up with the database.
          </>,
          <>
            <Key>An unknown call is not an error.</Key> A stale link renders &ldquo;That call is no longer
            available.&rdquo; with a 200, because retention hides rows rather than deleting them.
          </>,
        ]}
      />

      <h3 className="pt-1 font-display text-[15px] font-bold">Settings and retention</h3>
      <p>
        The panel at the bottom of the page stores one row in{" "}
        <code className="font-mono text-[12px]">assistant_settings.ai_call_observability</code>: whether bodies may be
        stored, the per-body cap, and the retention window (0–3,650 days, where <em>0</em> means keep everything).
        In normal mode, turning capture on requires the explicit confirmation <em>&ldquo;I understand this stores sensitive prompt
        content&rdquo;</em>; the server refuses a request that skips it, and a corrupt settings row re-reads as off. Unauthenticated demo mode may turn capture off, but refuses enabling it, changing retention policy or archiving calls.
      </p>
      <Bullets
        items={[
          <>
            <Key>Archive, never delete.</Key> A retention run stamps{" "}
            <code className="font-mono text-[12px]">ai_calls.archived_at</code> on rows older than the window. They leave
            the default list, stay counted as archived, and stay readable through the archived filter. Nothing ever
            deletes a call or its body files, and a window of <em>keep everything</em> refuses the run with a readable reason rather than
            doing nothing silently.
          </>,
          <>
            <Key>Archive runs reach the audit log.</Key> The <code className="font-mono text-[12px]">/audit</code>{" "}
            retention panel routes <code className="font-mono text-[12px]">ai_call</code> rows through the same stored
            mark and records the run; telemetry carries its own flag, so no separate archive mark is written for it.
          </>,
          <>
            <Key>Owner-CEO business rule.</Key> In normal mode, settings and telemetry retention require a valid revocable staff session linked to the active owner-CEO; a CEO-ranked non-owner is refused, and the database is re-read on every call. This is a business rule on the one shared workspace login, not individual-human identity. The console itself is readable by every signed-in staff account; only the form is gated. Demo mode has no authenticated identity; it blocks capture enablement, retention changes and archiving, while allowing capture to be turned off.
          </>,
          <>
            <Key>Every call, every workflow.</Key> Chat, stand-ups, meetings and SDLC reports all pass their workflow
            name, so the aggregate cards separate a cheap chat turn from an expensive report without any extra
            bookkeeping.
          </>,
        ]}
      />

      <p className="rounded-xl bg-lake-100/60 px-3 py-2 text-[12px] text-lake-800">
        The instrumented call-flow chart is on the{" "}
        <Link href="/visual-guide" className="font-semibold underline underline-offset-2">
          visual guide
        </Link>
        , alongside every other Mermaid diagram.
      </p>
    </Section>
  );
}

export function GuideFinanceSection() {
  return (
    <Section id="finance" eyebrow="Money" title="Finance and budget">
      <p>
        <code className="font-mono text-[12px]">/finance</code> shows a budget per project, what has actually been
        spent, what is still committed, the variance and the burn rate against delivery. Every recorded number is derived
        from a stored record by <code className="font-mono text-[12px]">src/features/finance/domain/finance.ts</code>; the page also carries a
        forecast of monthly revenue and cost, assembled by <code className="font-mono text-[12px]">src/features/finance/domain/forecast.ts</code>{" "}
        using the trend model in <code className="font-mono text-[12px]">src/features/finance/domain/forecast-series.ts</code>, and always shown as a range — see the next section for the method. Where a figure cannot be derived, the page says
        so instead of estimating.
      </p>
      <Bullets
        items={[
          <>
            <Key>Budgets</Key> live in <code className="font-mono text-[12px]">project_budgets</code> — one row per
            project with the approved amount, a cost-per-point rate, a note and who last changed it.
          </>,
          <>
            <Key>The ledger</Key> is <code className="font-mono text-[12px]">finance_entries</code>, append-only, with a
            category, description, signed integer amount and the date the cost was incurred. Corrections are{" "}
            <em>adjustment</em> rows, never edits.
          </>,
          <>
            <Key>Revenue is a ledger too.</Key> <code className="font-mono text-[12px]">revenue_entries</code> mirrors the
            cost ledger: a stream (<code className="font-mono text-[12px]">licences | subscriptions | services | support | other | adjustment</code>),
            a description, a signed integer amount and the day the revenue was recognised. Corrections are{" "}
            <em>adjustment</em> rows, never edits. Only the CEO and CFO may record revenue; the CTO and managers read the
            forecast but cannot write the actuals behind it.
          </>,
          <>
            <Key>Recorded, never estimated.</Key> There is no revenue figure anywhere that does not trace to a{" "}
            <code className="font-mono text-[12px]">revenue_entries</code> row, and no cost figure that does not trace to{" "}
            <code className="font-mono text-[12px]">finance_entries</code> or <code className="font-mono text-[12px]">project_sprints</code>.
          </>,
          <>
            <Key>Labour is derived, not typed.</Key> Points recorded as delivered in{" "}
            <code className="font-mono text-[12px]">project_sprints</code> × the project rate give the labour spend; the
            points still open in the live sprint give the committed spend. A project with no recorded sprint says{" "}
            <em>no sprint recorded</em> on its line, and a project with no delivered point reports no cost per point
            rather than zero.
          </>,
          <>
            <Key>Money is integer rupiah.</Key> Amounts are stored as whole-rupiah integers and formatted as{" "}
            <code className="font-mono text-[12px]">Rp 1.250.000</code>; there are no floating-point amounts anywhere in
            the path.
          </>,
          <>
            <Key>Access follows the rank model.</Key> CEO, CFO and CTO see the portfolio rollup and may write budgets and
            ledger rows. A manager sees budget lines for their own projects, read-only, with no rollup. Everyone else
            sees a clear notice and no figures.
          </>,
          <>
            <Key>The forecast is a projection.</Key> The page projects monthly revenue and cost up to six months ahead,
            always as a range (trend ± 1σ) with a confidence — computed by <code className="font-mono text-[12px]">src/features/finance/domain/forecast-series.ts</code>,
            labelled <em>Forecast</em>, and never presented as a recorded fact. See the next section.
          </>,
          <>
            <Key>Idempotent demo money.</Key> <code className="font-mono text-[12px]">ensureFinanceSeed()</code> gives each
            demo project a budget and two ledger rows only when it has none, so a fresh install has something real to
            read and a re-run changes nothing. <code className="font-mono text-[12px]">ensureForecastSeed()</code> additionally
            seeds thirty complete months of monthly revenue rows (two streams per project, three for even-numbered ids) and one
            clearly-labelled <code className="font-mono text-[12px]">Demo seed ·</code> cost row per month a project has no
            ledger row — enough history to demonstrate year-on-year. It is demo data, replaced by real records as they are
            entered, and it never overwrites a month that already carries rows.
          </>,
        ]}
      />
      <p className="rounded-xl bg-paper px-3 py-2 text-[12px] text-ink-2">
        The finance viewpoint is stored in the <code className="font-mono text-[11px]">rimora-finance-view</code> cookie
        and re-read server-side for every write, exactly like the project board&apos;s role switch. Like that switch it
        is a simulation of finance access, not an identity control. Staff access is separately protected by the shared workspace login, which does not distinguish individual people.
      </p>
    </Section>
  );
}
