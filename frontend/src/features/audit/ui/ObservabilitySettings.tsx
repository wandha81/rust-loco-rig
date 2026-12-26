"use client";

import { useState } from "react";
import { AlertTriangle, Archive, Lock, ShieldCheck, Undo2 } from "lucide-react";
import { archiveAiCalls, saveAiCallObservabilitySettings } from "@/features/audit/server/actions";
import { Chip } from "@/components/ui";
import { AI_CALL_MAX_BODY_CHARS, AI_CALL_MAX_RETENTION_DAYS, type AiCallObservabilitySettingsDTO } from "@/features/telemetry/ui/ai-call-vocab";

/* ---------- settings ---------- */

function ObservabilitySettings({
  settings,
  isCeo,
  demoMode,
  outsideWindow,
  onDone,
}: {
  settings: AiCallObservabilitySettingsDTO;
  isCeo: boolean;
  demoMode: boolean;
  outsideWindow: number;
  onDone: () => void;
}) {
  const [captureBodies, setCaptureBodies] = useState(settings.captureBodies);
  const [maxBodyChars, setMaxBodyChars] = useState(String(settings.maxBodyChars));
  const [retentionDays, setRetentionDays] = useState(String(settings.retentionDays));
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const turningOn = captureBodies && !settings.captureBodies;

  async function run(
    action: () => Promise<{ ok: boolean; error?: string; message?: string }>,
    okText: string,
  ) {
    if (busy) return;
    setBusy(true);
    setFlash(null);
    try {
      const result = await action();
      if (result.ok) {
        setFlash({ tone: "ok", text: result.message ?? okText });
        setConfirmed(false);
        onDone();
      } else {
        setFlash({ tone: "error", text: result.error ?? "That did not work. Please try again." });
      }
    } catch {
      setFlash({ tone: "error", text: "The request failed. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  const save = () =>
    run(
      () =>
        saveAiCallObservabilitySettings({
          captureBodies,
          maxBodyChars: Number(maxBodyChars),
          retentionDays: Number(retentionDays),
          captureConfirmed: turningOn ? confirmed : true,
        }),
      "Observability settings saved.",
    );

  const archive = () =>
    run(async () => {
      const result = await archiveAiCalls({ retentionDays: Number(retentionDays) });
      if (!result.ok) return result;
      return {
        ok: true as const,
        error: undefined,
        message: result.data.hidden
          ? `${result.data.hidden.toLocaleString()} call${result.data.hidden === 1 ? "" : "s"} hidden from the default list. Nothing was deleted.`
          : "Nothing was old enough to archive. Nothing was deleted.",
      };
    }, "");

  return (
    <section id="observability" aria-labelledby="ai-settings-title" className="card mt-4 scroll-mt-24 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="ai-settings-title" className="flex items-center gap-1.5 font-display text-[15px] font-bold">
          <ShieldCheck size={15} className="text-mint-800" aria-hidden="true" /> Storage and retention
        </h2>
        <Chip tone={settings.captureBodies ? "clay" : "mint"} dot>
          Body capture {settings.captureBodies ? "on" : "off"}
        </Chip>
        <Chip tone="neutral">Retention: {settings.retentionDays === 0 ? "keep everything" : `${settings.retentionDays} days`}</Chip>
        <Chip tone={outsideWindow ? "clay" : "mint"}>{outsideWindow.toLocaleString()} ready to hide</Chip>
        {!isCeo && !demoMode && (
          <Chip tone="neutral">
            <Lock size={10} aria-hidden="true" /> Read-only
          </Chip>
        )}
      </div>

      <p className="mt-2 text-[12px] leading-relaxed text-ink-2">
        Every attempt records its metadata — provider, model, workflow, bot, status, latency, sizes, hash and the usage
        the provider reported. Bodies are a separate, opt-in choice:{" "}
        <strong className="font-semibold text-ink">
          body capture stores system prompts, rank-scoped documents, and organization context
        </strong>
        . Keep it off when people who know the shared workspace password should not see this content: staff share one login,
        so it does not identify individual people. The owner-CEO rule checks current workspace rows; it does not prove who is using the credential.
      </p>
      {demoMode && (
        <p role="status" className="mt-2 rounded-xl border border-clay-300 bg-clay-100 px-3 py-2 text-[12px] leading-relaxed text-clay-900">
          In unauthenticated demo mode, body capture may be turned off only. Enabling capture, changing retention policy and archiving are unavailable.
        </p>
      )}

      {!isCeo && !demoMode ? (
        <p className="mt-2 rounded-xl border border-line bg-paper px-3 py-2 text-[12px] text-ink-3">
          Only the active owner-CEO may change these settings or run telemetry retention; this current-row business rule does not identify an individual person. The values above are what the workspace is using right now.
        </p>
      ) : (
        <>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <div>
              <span className="label">Body capture</span>
              <label className="mt-1 flex items-center gap-2 text-[12px]">
                <input
                  type="checkbox"
                  checked={captureBodies}
                  onChange={(event) => {
                    setCaptureBodies(event.target.checked);
                    if (!event.target.checked) setConfirmed(false);
                  }}
                  disabled={busy || (demoMode && (!settings.captureBodies || !captureBodies))}
                  className="size-4"
                />
                Store request and response bodies
              </label>
            </div>
            <div>
              <label htmlFor="ai-max-body" className="label">
                Max characters per body
              </label>
              <input
                id="ai-max-body"
                type="number"
                min={0}
                max={AI_CALL_MAX_BODY_CHARS}
                step={100}
                value={maxBodyChars}
                onChange={(event) => setMaxBodyChars(event.target.value)}
                disabled={busy}
                className="field"
              />
            </div>
            <div>
              <label htmlFor="ai-retention" className="label">
                Keep calls for (days)
              </label>
              <input
                id="ai-retention"
                type="number"
                min={0}
                max={AI_CALL_MAX_RETENTION_DAYS}
                step={30}
                value={retentionDays}
                onChange={(event) => setRetentionDays(event.target.value)}
                disabled={busy || demoMode}
                className="field"
              />
              <p className="mt-1 text-[10px] text-ink-3">0 keeps everything.</p>
            </div>
          </div>

          {turningOn && (
            <label className="mt-3 flex items-start gap-2 rounded-xl border border-clay-100 bg-clay-50 px-3 py-2 text-[12px] text-clay-800">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
                disabled={busy}
                className="mt-0.5 size-4"
              />
              <span>I understand this stores sensitive prompt content.</span>
            </label>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-sm btn-primary" onClick={() => void save()} disabled={busy}>
              {busy ? "Saving…" : "Save settings"}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => void archive()}
              disabled={busy || Number(retentionDays) === 0 || demoMode}
              title={demoMode ? "Archiving is unavailable in demo mode." : Number(retentionDays) === 0 ? "Retention is set to keep everything." : undefined}
            >
              <Archive size={13} aria-hidden="true" /> Archive older calls
            </button>
            {flash && (
              <span
                role="status"
                className={`inline-flex items-center gap-1.5 text-[12px] font-semibold ${flash.tone === "ok" ? "text-mint-800" : "text-clay-800"}`}
              >
                {flash.tone === "ok" ? <ShieldCheck size={13} aria-hidden="true" /> : <AlertTriangle size={13} aria-hidden="true" />}
                {flash.text}
              </span>
            )}
          </div>

          <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-relaxed text-ink-3">
            <Undo2 size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
            Archiving hides rows from the default list; it never deletes one. They stay readable through the archived
            filter, and the run is recorded on the audit log.
          </p>
        </>
      )}
    </section>
  );
}

export { ObservabilitySettings };
