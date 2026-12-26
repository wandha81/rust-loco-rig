import type { Metadata } from "next";
import { Chip, PageHeader } from "@/components/ui";
import { AiCallsConsole } from "@/features/audit/ui/AiCallsConsole";
import { LiveRefresh } from "@/components/ui";
import { agentRosterRepository } from "@/features/agents";
import { resolveCeo } from "@/platform/auth/ceo";
import { isAuthDisabled } from "@/platform/auth/session-rules";
import {
  AI_CALL_SETTINGS_DEFAULT,
  countAiCallsOutsideWindow,
  getAiCallAggregates,
  getAiCallDetail,
  getAiCallSettings,
  getAiCalls,
  getAiCallTraceSpans,
  resolveAiCallTraceRunId,
} from "@/features/telemetry";
import { parseAiCallFilters, type AiCallFilters } from "@/features/telemetry/ui/ai-call-vocab";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "AI calls" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * The AI call observability console.
 *
 * Everything here is a read. The page never reaches a provider: it renders what `callProvider`
 * already recorded, which is the whole point of the trail — the console is useful after the
 * fact, when the call itself is long gone. Filters live in the URL so a view can be shared and
 * survives a reload; the only server rules that matter are in `parseAiCallFilters`, which drops
 * anything it does not recognise rather than trusting it.
 *
 * The settings form is owner-CEO-only in `actions.ts`; this page only decides whether to *show* it.
 * `isCeo` is convenience, not a gate.
 */
export default async function AiCallsPage({ searchParams }: { searchParams: SearchParams }) {
  const [params, agents, settings] = await Promise.all([
    searchParams,
    agentRosterRepository.listRoster(),
    getAiCallSettings(),
  ]);

  const demoMode = isAuthDisabled();
  const filters: AiCallFilters = parseAiCallFilters(params ?? {});
  const rawCall = params?.call;
  const callId = (Array.isArray(rawCall) ? rawCall[0] ?? "" : rawCall ?? "").trim().slice(0, 200);

  // A `traceId` filter narrows the list through the run id its spans carry: an unknown
  // trace resolves to a sentinel that matches nothing rather than being ignored, and a
  // user-set `runId` must agree with it or the view is empty. Spans only ever *read*.
  const TRACE_NO_MATCH = "__trace_no_match__";
  const traceRunId = filters.traceId ? await resolveAiCallTraceRunId(filters.traceId) : null;
  const listFilters: AiCallFilters =
    filters.traceId && traceRunId && (!filters.runId || traceRunId === filters.runId)
      ? { ...filters, runId: traceRunId }
      : filters.traceId
        ? { ...filters, runId: TRACE_NO_MATCH }
        : filters;

  const [page, aggregates, detail, traceSpans] = await Promise.all([
    getAiCalls(listFilters),
    getAiCallAggregates(listFilters),
    callId ? getAiCallDetail(callId) : Promise.resolve(null),
    callId ? getAiCallTraceSpans(callId) : Promise.resolve(null),
  ]);

  // A second count, not a second page of rows: "how many are hidden here" only matters when the
  // view is showing the active rows, and it is the same bounded `WHERE` the list already used.
  const archivedCount =
    filters.archived === "active"
      ? (await getAiCalls({ ...listFilters, archived: "archived", page: 1, pageSize: 1 })).total
      : page.total;

  const outsideWindow = await countAiCallsOutsideWindow(
    settings.retentionDays || AI_CALL_SETTINGS_DEFAULT.retentionDays,
  );

  // This only controls presentation. The page also requires a staff session, and every write
  // independently checks the authenticated operator against the current owner-CEO record.
  const ceo = resolveCeo(agents);
  const isCeo = ceo !== null;

  return (
    <div className="pb-10">
      <PageHeader
        eyebrow="AI harness"
        title="AI calls"
        aside={
          <div className="flex flex-wrap items-center gap-2">
            <LiveRefresh intervalMs={30_000} />
            <Chip tone={settings.captureBodies ? "clay" : "neutral"} dot>
              Body capture {settings.captureBodies ? "on" : "off"}
            </Chip>
          </div>
        }
      >
        Every model call the harness makes, recorded as it happens — provider-reported tokens, latency
        and outcome, with redacted headers. Nothing here re-runs a call.
      </PageHeader>
      <AiCallsConsole
        filters={filters}
        page={page}
        aggregates={aggregates}
        detail={detail}
        spans={traceSpans?.spans ?? null}
        requestedCallId={callId || null}
        settings={settings}
        agents={agents}
        isCeo={isCeo}
        demoMode={demoMode}
        archivedCount={archivedCount}
        outsideWindow={outsideWindow}
      />
    </div>
  );
}
