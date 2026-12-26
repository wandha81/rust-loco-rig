"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Check, Trash2 } from "lucide-react";
import { deleteModel, saveModelRequest } from "@/features/agents/server/actions";
import HeaderEditor from "@/features/agents/ui/HeaderEditor";
import { PROVIDER_LABEL, type ModelApiType, type ModelDTO, type ModelHeader, type Provider } from "@/shared/model";
import { defaultProviderBaseUrl, supportsModelApiType } from "@/shared/model";
import { DEFAULT_USER_AGENT, keySlotLabel } from "./agent-console-vocab";

export function ModelRow({
  model,
  assigned,
  connected,
  slots,
  defaultUserAgent,
}: {
  model: ModelDTO;
  /** The bots this model is attached to, so the delete block can name them and link to each. */
  assigned: { id: number; name: string }[];
  connected: boolean;
  slots: boolean[];
  defaultUserAgent: string;
}) {
  const agentCount = assigned.length;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [keySlotIndex, setKeySlotIndex] = useState(model.keySlotIndex === null ? "" : String(model.keySlotIndex));
  const [baseUrl, setBaseUrl] = useState(model.baseUrl || defaultProviderBaseUrl(model.provider));
  const [apiType, setApiType] = useState<ModelApiType | "">(model.apiType ?? "");
  const [modelId, setModelId] = useState(model.modelId);
  const [headers, setHeaders] = useState<ModelHeader[]>(model.headers);
  const [userAgent, setUserAgent] = useState(model.userAgent);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const deleteRef = useRef<HTMLDivElement>(null);

  // Opened from the row's delete control: bring the confirmation into view and focus it.
  useEffect(() => {
    if (open && confirmOpen) deleteRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [open, confirmOpen]);

  function openDelete() {
    setOpen(true);
    setConfirmOpen(true);
    setDeleteError(null);
  }

  const activeSlot = model.keySlotIndex === null ? "Provider default" : keySlotLabel(model.keySlotIndex);

  async function save() {
    if (busy) return;
    setBusy(true);
    setStatus(null);
    setFields({});
    try {
      const res = await saveModelRequest({ id: model.id, baseUrl, apiType: supportsModelApiType(model.provider) && apiType ? apiType : null, modelId, keySlotIndex: keySlotIndex === "" ? null : Number(keySlotIndex), userAgent, headers });
      if (res.ok) {
        setStatus({ tone: "ok", text: "Model settings saved." });
        router.refresh();
      } else {
        setStatus({ tone: "err", text: res.error });
        setFields(res.fields ?? {});
      }
    } catch {
      setStatus({ tone: "err", text: "The request settings could not be saved. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await deleteModel({ id: model.id, confirm: confirmText });
      if (res.ok) {
        router.refresh();
        return;
      }
      setDeleteError(res.error);
    } catch {
      setDeleteError("The model could not be deleted. Check your connection and try again.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <li className="rounded-xl border border-line">
      <div className="flex items-center justify-between gap-3 p-3">
        <button
          type="button"
          className="min-w-0 flex-1 text-left"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          <p className="truncate text-sm font-semibold">{model.label}</p>
          <p className="truncate text-[12px] text-ink-3">
            {PROVIDER_LABEL[model.provider]} · <span className="font-mono">{model.modelId}</span> ·{" "}
            <span className="font-mono">{activeSlot}</span>
            {model.headers.length > 0 ? ` · ${model.headers.length} header${model.headers.length === 1 ? "" : "s"}` : ""}
          </p>
        </button>
        <div className="flex shrink-0 items-center gap-2.5">
          <span className="font-mono text-[12px] text-ink-2">
            {agentCount} {agentCount === 1 ? "bot" : "bots"}
          </span>
          <span
            className={`size-2 rounded-full ${connected ? "bg-mint-500" : "bg-sun-500"}`}
            title={connected ? "Provider connected" : "No API key set for this provider"}
            role="img"
            aria-label={connected ? "Provider connected" : "No API key set for this provider"}
          />
          <button
            type="button"
            className="btn btn-sm btn-ghost text-clay-800"
            onClick={openDelete}
            disabled={deleting}
            aria-label={`Delete ${model.label}`}
            title={
              agentCount > 0
                ? `${model.label} is assigned to ${agentCount} ${agentCount === 1 ? "bot" : "bots"} — reassign them before deleting it.`
                : `Delete ${model.label}`
            }
          >
            <Trash2 size={15} aria-hidden="true" />
          </button>
          <button type="button" className="btn btn-sm btn-outline" onClick={() => setOpen((value) => !value)}>
            {open ? "Close" : "Configure"}
          </button>
        </div>
      </div>

      {open && (
        <div className="space-y-3 border-t border-line p-3">
          <div ref={deleteRef} className="rounded-xl border border-clay-100 bg-clay-50 p-3">
            <p className="text-[12px] font-semibold text-clay-800">Delete this model</p>
            {agentCount > 0 ? (
              <>
                <p className="mt-1 text-[12px] leading-relaxed text-ink-2">
                  <span className="font-mono">{model.label}</span> is still assigned to {agentCount}{" "}
                  {agentCount === 1 ? "bot" : "bots"} — reassign them before it can be deleted.
                </p>
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {assigned.slice(0, 6).map((bot) => (
                    <li key={bot.id}>
                      <Link
                        href={`/agents?agent=${bot.id}`}
                        className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-1 text-[12px] font-semibold hover:border-mint-600 hover:bg-mint-50"
                      >
                        {bot.name}
                      </Link>
                    </li>
                  ))}
                  {assigned.length > 6 && (
                    <li className="px-1 py-1 text-[12px] text-ink-3">+{assigned.length - 6} more</li>
                  )}
                </ul>
              </>
            ) : confirmOpen ? (
              <div className="mt-1.5 flex flex-wrap items-end gap-2">
                <div className="min-w-[220px] flex-1">
                  <label htmlFor={`confirm-${model.id}`} className="label">
                    Type <span className="font-mono">{model.label}</span> to delete it
                  </label>
                  <input
                    id={`confirm-${model.id}`}
                    className="field"
                    value={confirmText}
                    onChange={(e) => setConfirmText(e.target.value)}
                    autoComplete="off"
                    autoFocus
                    aria-invalid={Boolean(deleteError)}
                    aria-describedby={deleteError ? `confirm-${model.id}-err` : undefined}
                    disabled={deleting}
                  />
                </div>
                <button type="button" className="btn btn-sm btn-primary" onClick={() => void remove()} disabled={deleting || !confirmText.trim()}>
                  {deleting ? "Deleting…" : "Delete model"}
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => {
                    setConfirmOpen(false);
                    setConfirmText("");
                    setDeleteError(null);
                  }}
                  disabled={deleting}
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button type="button" className="btn btn-sm btn-ghost text-clay-800 mt-1" onClick={() => setConfirmOpen(true)}>
                <Trash2 size={14} aria-hidden="true" />
                Delete model…
              </button>
            )}
            {deleteError && (
              <p id={`confirm-${model.id}-err`} role="alert" className="error-text">
                {deleteError}
              </p>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor={`base-url-${model.id}`} className="label">Base URL</label>
              <input id={`base-url-${model.id}`} className="field font-mono text-[12px]" type="url" maxLength={300} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} aria-invalid={Boolean(fields.baseUrl)} />
              {fields.baseUrl && <p className="error-text">{fields.baseUrl}</p>}
            </div>
            {supportsModelApiType(model.provider) && (
              <div>
                <label htmlFor={`api-type-${model.id}`} className="label">API type</label>
                <select id={`api-type-${model.id}`} className="field" value={apiType} onChange={(e) => setApiType(e.target.value as ModelApiType | "")}>
                  <option value="">Provider default (Chat Completions)</option>
                  <option value="chat_completions">Chat Completions</option>
                  <option value="responses">Responses</option>
                </select>
                {fields.apiType && <p className="error-text">{fields.apiType}</p>}
              </div>
            )}
            <div className="sm:col-span-2">
              <label htmlFor={`model-id-${model.id}`} className="label">Model ID</label>
              <input id={`model-id-${model.id}`} className="field font-mono" type="text" maxLength={100} value={modelId} onChange={(e) => setModelId(e.target.value)} aria-invalid={Boolean(fields.modelId)} />
              {fields.modelId && <p className="error-text">{fields.modelId}</p>}
            </div>
            <div>
              <label htmlFor={`slot-${model.id}`} className="label">
                API key slot
              </label>
              <select id={`slot-${model.id}`} className="field" value={keySlotIndex} onChange={(e) => setKeySlotIndex(e.target.value)}>
                <option value="">Provider default</option>
                {slots.map((isSet, index) => (
                  <option key={index} value={index}>
                    {keySlotLabel(index)} — {isSet ? "set" : "not set"}
                  </option>
                ))}
              </select>
              {fields.keySlotIndex && <p className="error-text">{fields.keySlotIndex}</p>}
            </div>
            <div>
              <label htmlFor={`ua-${model.id}`} className="label">
                User-Agent override <span className="font-normal text-ink-3">optional</span>
              </label>
              <input
                id={`ua-${model.id}`}
                className="field font-mono text-[12px]"
                maxLength={180}
                placeholder={defaultUserAgent || DEFAULT_USER_AGENT}
                value={userAgent}
                onChange={(e) => setUserAgent(e.target.value)}
                aria-invalid={Boolean(fields.userAgent)}
              />
              {fields.userAgent && <p className="error-text">{fields.userAgent}</p>}
            </div>
          </div>
          <HeaderEditor
            idPrefix={`model-${model.id}`}
            headers={headers}
            onChange={setHeaders}
            error={fields.headers}
            disabled={busy}
          />
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="btn btn-sm btn-primary" onClick={() => void save()} disabled={busy}>
              {busy ? "Saving…" : "Save model settings"}
            </button>
            {status && (
              <p role={status.tone === "ok" ? "status" : "alert"} className={`text-[12px] font-medium ${status.tone === "ok" ? "text-mint-800" : "text-clay-800"}`}>
                {status.text}
              </p>
            )}
          </div>

        </div>
      )}
    </li>
  );
}

/* ---------- workspace-wide User-Agent ---------- */
