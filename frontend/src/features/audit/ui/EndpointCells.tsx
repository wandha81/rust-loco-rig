import type { ReactNode } from "react";
import type { AiCallDetailDTO, AiCallSummaryDTO } from "@/features/telemetry/ui/ai-call-vocab";

/**
 * The three endpoint parameters (HTTP method, API base URL, request path) as detail-panel
 * metadata rows, plus the compact list cell. Extracted from AiCallsConsole so the console
 * file stays under its ratchet ceiling.
 */
export function endpointMetadataRows(detail: AiCallDetailDTO): { label: string; value: ReactNode }[] {
  return [
    { label: "HTTP method", value: detail.endpointMethod ? <code className="font-mono text-[11px]">{detail.endpointMethod}</code> : "—" },
    {
      label: "API base URL",
      value: detail.endpointBaseUrl ? <code className="font-mono text-[11px] break-all">{detail.endpointBaseUrl}</code> : "—",
    },
    {
      label: "Request path",
      value: detail.endpointPath ? <code className="font-mono text-[11px] break-all">{detail.endpointPath}</code> : "—",
    },
  ];
}

/** One list cell: `POST /path` with the base underneath; a dash on rows without an endpoint. */
export function EndpointListCell({ row }: { row: AiCallSummaryDTO }) {
  if (!row.endpointMethod) return <span className="text-[11px] text-ink-3">—</span>;
  return (
    <>
      <span className="font-mono text-[11px] font-semibold">
        {row.endpointMethod} {row.endpointPath}
      </span>
      <span className="block text-[10px] text-ink-3 break-all">{row.endpointBaseUrl}</span>
    </>
  );
}
