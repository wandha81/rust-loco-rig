"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { ObservabilitySettings } from "@/features/audit/ui/ObservabilitySettings";
import { FilterBar } from "./AiCallsFilterBar";
import { AggregatePanel } from "./AiCallsAggregatePanel";
import { DetailPanel } from "./AiCallsDetailPanel";
import { HistoryTable } from "./AiCallsHistoryTable";
import type { AiCallSpanDTO } from "@/features/telemetry";
import type { AgentRosterDTO } from "@/features/agents";
import type {
  AiCallAggregateDTO, AiCallDetailDTO, AiCallFilters, AiCallObservabilitySettingsDTO, AiCallPageDTO,
} from "@/features/telemetry/ui/ai-call-vocab";

/**
 * The AI Calls console: a filter bar, the aggregate visualiser, the call history and one call's
 * diagnostics. Reading is all the page does; the only writes are the CEO-gated settings and
 * archive actions below, and neither deletes a row.
 *
 * Token figures on this page come from the provider. Prompt-layer character counts are
 * estimates and say so. A call whose provider reported nothing says "no usage reported" rather
 * than showing a zero, which would read as a measurement.
 */
export function AiCallsConsole({
  filters,
  page,
  aggregates,
  detail,
  spans,
  requestedCallId,
  settings,
  agents,
  isCeo,
  demoMode,
  archivedCount,
  outsideWindow,
}: {
  filters: AiCallFilters;
  page: AiCallPageDTO;
  aggregates: AiCallAggregateDTO[];
  detail: AiCallDetailDTO | null;
  /** The selected call's bounded trace spans for the waterfall (null when no call is open). */
  spans: AiCallSpanDTO[] | null;
  /** The `call` param as requested, so an unknown id can be named honestly. */
  requestedCallId: string | null;
  settings: AiCallObservabilitySettingsDTO;
  agents: AgentRosterDTO[];
  isCeo: boolean;
  demoMode: boolean;
  archivedCount: number;
  outsideWindow: number;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();

  const refresh = () => startTransition(() => router.refresh());

  return (
    <>
      <FilterBar filters={filters} agents={agents} />

      <AggregatePanel aggregates={aggregates} filters={filters} />

      {/* Keyed on the selection so the expand/collapse state resets with the call it belongs
          to — a stale "show more" from the previous body would be misleading. */}
      <DetailPanel
        key={detail?.callId ?? requestedCallId ?? "none"}
        detail={detail}
        spans={spans ?? []}
        requestedCallId={requestedCallId}
        filters={filters}
      />

      <HistoryTable page={page} filters={filters} selectedCall={requestedCallId} archivedCount={archivedCount} />

      <ObservabilitySettings settings={settings} isCeo={isCeo} demoMode={demoMode} outsideWindow={outsideWindow} onDone={refresh} />
    </>
  );
}
