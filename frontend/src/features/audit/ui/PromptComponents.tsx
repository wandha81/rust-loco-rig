import { Gauge } from "lucide-react";
import { Chip } from "@/components/ui";
import type { AiCallDetailDTO } from "@/features/telemetry/ui/ai-call-vocab";

/** Per-call prompt-layer character counts (estimates), extracted from AiCallsConsole. */
export function PromptComponents({ detail }: { detail: AiCallDetailDTO }) {
  const components = detail.promptComponents;
  if (!components) {
    return (
      <p className="mt-4 rounded-xl border border-line bg-paper px-3 py-2 text-[12px] text-ink-3">
        No prompt-component sizes were recorded for this call.
      </p>
    );
  }
  const order: { key: keyof typeof components; label: string }[] = [
    { key: "systemChars", label: "System" },
    { key: "contextChars", label: "Shared + rank context" },
    { key: "skillsChars", label: "Skills" },
    { key: "historyChars", label: "History" },
    { key: "userTurnChars", label: "User turn" },
    { key: "totalChars", label: "Total" },
    { key: "prepChars", label: "After prep" },
  ];
  const rows = order.filter((row) => typeof components[row.key] === "number");
  const total = components.totalChars ?? 0;

  return (
    <div className="mt-4 rounded-xl border border-line bg-paper p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex items-center gap-1.5 text-[12px] font-bold">
          <Gauge size={13} className="text-lake-800" aria-hidden="true" /> Prompt components
        </h3>
        <Chip tone="sun">Character counts (estimates)</Chip>
      </div>
      <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
        {rows.map((row) => {
          const value = components[row.key] as number;
          const share = total > 0 && row.key !== "totalChars" && row.key !== "prepChars" ? Math.round((value / total) * 100) : null;
          return (
            <li key={row.key} className="text-[12px]">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-ink-2">{row.label}</span>
                <span className="font-mono text-[11px] tabular-nums">
                  {value.toLocaleString("en-US")}
                  {share !== null && <span className="text-ink-3"> · {share}%</span>}
                </span>
              </div>
              {share !== null && (
                <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-line" aria-hidden="true">
                  <div className="h-full rounded-full bg-lake-500" style={{ width: `${Math.min(100, share)}%` }} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[11px] leading-relaxed text-ink-3">
        These are character counts used to trace which prompt layer grew a call. They are estimates, not token counts —
        the token figures above come from the provider.
      </p>
    </div>
  );
}
