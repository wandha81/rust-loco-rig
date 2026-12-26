"use client";

import { useState, type FormEvent } from "react"; import { useRouter } from "next/navigation"; import { Check, Plus } from "lucide-react";
import { addModel } from "@/features/agents/server/actions"; import HeaderEditor from "@/features/agents/ui/HeaderEditor"; import { PROVIDERS, PROVIDER_LABEL, type ModelApiType, type ModelDTO, type ModelHeader, type Provider } from "@/shared/model"; import { defaultProviderBaseUrl, OPENCODE_DOCS_MODELS_URL, OPENCODE_GO_ENDPOINT, OPENCODE_MODELS_LIST_URL, OPENCODE_PAYG_ENDPOINT, OPENCODE_PAYG_PRESET_MODELS, supportsModelApiType } from "@/shared/model"; import { DEFAULT_USER_AGENT, keySlotLabel } from "./agent-console-vocab"; import { ModelRow } from "./ModelRow"; import type { AgentRosterDTO } from "../domain/roster-dto";

export function ModelCatalogue({
  models,
  agents,
  connections,
  keySlots,
  defaultUserAgent,
}: {
  models: ModelDTO[];
  agents: AgentRosterDTO[];
  connections: Record<Provider, boolean>;
  keySlots: Record<Provider, boolean[]>;
  defaultUserAgent: string;
}) {
  const router = useRouter();
  const [label, setLabel] = useState("");
  const [provider, setProvider] = useState<Provider>("openai");
  const [baseUrl, setBaseUrl] = useState(defaultProviderBaseUrl("openai"));
  const [apiType, setApiType] = useState<ModelApiType | "">("");
  const [modelId, setModelId] = useState("");
  const [keySlotIndex, setKeySlotIndex] = useState<string>("");
  const [headers, setHeaders] = useState<ModelHeader[]>([]);
  const [userAgent, setUserAgent] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const next: Record<string, string> = {};
    if (label.trim().length < 2) next.label = "Give the model a display name.";
    if (modelId.trim().length < 2) next.modelId = "Enter the model ID from the provider's docs.";
    setFields(next);
    setAdded(null);
    if (Object.keys(next).length) return;

    setBusy(true);
    setError(null);
    try {
      const res = await addModel({ label, provider, baseUrl, apiType: supportsModelApiType(provider) && apiType ? apiType : null, modelId, keySlotIndex: keySlotIndex === "" ? null : Number(keySlotIndex), userAgent, headers });
      if (res.ok) {
        setAdded(`${res.data.label} is now available to assign.`);
        setLabel("");
        setModelId("");
        setKeySlotIndex("");
        setHeaders([]);
        setUserAgent("");
        router.refresh();
      } else {
        setError(res.error);
        setFields(res.fields ?? {});
      }
    } catch {
      setError("The model could not be added. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card p-5" aria-labelledby="catalogue">
      <h2 id="catalogue" className="font-display text-lg font-bold">
        Model catalogue
      </h2>
      <p className="mt-1 text-[13px] leading-relaxed text-ink-2">
        The models you can attach to a bot. Configure its base URL, exact model ID and (for OpenAI-compatible endpoints) API type,
        then choose the API key slot, custom headers and User-Agent. These settings stay editable after adding. Every row carries a delete control — a model that a bot
        still uses cannot be deleted until those bots are reassigned.
      </p>

      {models.length === 0 ? (
        <p className="mt-4 rounded-xl border border-dashed border-line-2 p-4 text-sm text-ink-2">
          The catalogue is empty. Add a model below to start assigning it.
        </p>
      ) : (
        <ul className="mt-4 space-y-2.5">
          {models.map((m) => (
            <ModelRow
              key={m.id}
              model={m}
              assigned={agents
                .filter((a) => a.modelId === m.id)
                .map((a) => ({ id: a.id, name: a.name }))}
              connected={connections[m.provider]}
              slots={keySlots[m.provider] ?? []}
              defaultUserAgent={defaultUserAgent}
            />
          ))}
        </ul>
      )}

      <form onSubmit={submit} noValidate className="mt-5 border-t border-line pt-5">
        <h3 className="text-sm font-semibold">Add a model</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="m-label" className="label">
              Display name
            </label>
            <input
              id="m-label"
              className="field"
              maxLength={60}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              aria-invalid={Boolean(fields.label)}
              aria-describedby={fields.label ? "m-label-err" : undefined}
            />
            {fields.label && (
              <p id="m-label-err" className="error-text">
                {fields.label}
              </p>
            )}
          </div>
          <div>
            <label htmlFor="m-provider" className="label">
              Provider
            </label>
            <select
              id="m-provider"
              className="field"
              value={provider}
              onChange={(e) => {
                const nextProvider = e.target.value as Provider;
                setProvider(nextProvider);
                setBaseUrl(defaultProviderBaseUrl(nextProvider));
                setApiType("");
                setKeySlotIndex("");
              }}
            >
              {PROVIDERS.map((p) => (
                <option key={p} value={p}>
                  {PROVIDER_LABEL[p]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="m-base-url" className="label">Base URL</label>
            <input
              id="m-base-url"
              className="field font-mono text-[12px]"
              maxLength={300}
              type="url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              aria-invalid={Boolean(fields.baseUrl)}
              placeholder={defaultProviderBaseUrl(provider)}
            />
            {fields.baseUrl && <p className="error-text">{fields.baseUrl}</p>}
          </div>
          {supportsModelApiType(provider) && (
            <div>
              <label htmlFor="m-api-type" className="label">API type</label>
              <select id="m-api-type" className="field" value={apiType} onChange={(e) => setApiType(e.target.value as ModelApiType | "")}>
                <option value="">Provider default (Chat Completions)</option>
                <option value="chat_completions">Chat Completions</option>
                <option value="responses">Responses</option>
              </select>
              {fields.apiType && <p className="error-text">{fields.apiType}</p>}
            </div>
          )}
          <div className="sm:col-span-2">
            <label htmlFor="m-id" className="label">
              Model ID
            </label>
            <input
              id="m-id"
              className="field font-mono"
              maxLength={100}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={modelId}
              onChange={(e) => setModelId(e.target.value)}
              aria-invalid={Boolean(fields.modelId)}
              aria-describedby={fields.modelId ? "m-id-err" : "m-id-hint"}
            />
            {fields.modelId ? (
              <p id="m-id-err" className="error-text">
                {fields.modelId}
              </p>
            ) : (
              <p id="m-id-hint" className="mt-1.5 text-[12px] text-ink-3">
                Exactly as the provider lists it, with no spaces.
              </p>
            )}
          </div>
          {provider === "opencode_payg" && (
            <div className="sm:col-span-2 rounded-xl border border-line bg-paper p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[12px] font-semibold text-ink">OpenCode Pay-as-you-go quick picks</p>
                <span className="font-mono text-[11px] text-ink-3">{OPENCODE_PAYG_ENDPOINT}</span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-ink-2">
                Billed from OpenCode workspace credits via the Console Inference API. Pick a paid chat model below or copy any paid ID from{" "}
                <a href={OPENCODE_MODELS_LIST_URL} target="_blank" rel="noreferrer" className="font-mono underline hover:text-ink">
                  /inference/v1/models
                </a>{" "}
                (see{" "}
                <a href={OPENCODE_DOCS_MODELS_URL} target="_blank" rel="noreferrer" className="underline hover:text-ink">
                  OpenCode docs
                </a>
                ; free-tier models return HTTP 403 outside OpenCode CLI).
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {OPENCODE_PAYG_PRESET_MODELS.map((preset) => {
                  const selectedPreset = modelId === preset.modelId;
                  return (
                    <button
                      key={preset.modelId}
                      type="button"
                      onClick={() => {
                        setModelId(preset.modelId);
                        if (!label.trim() || OPENCODE_PAYG_PRESET_MODELS.some((p) => p.label === label.trim())) {
                          setLabel(preset.label);
                        }
                      }}
                      className={`rounded-lg border px-2 py-1 text-left text-[11px] transition-colors ${
                        selectedPreset
                          ? "border-mint-600 bg-mint-50 text-mint-900"
                          : "border-line bg-surface text-ink-2 hover:border-ink-3 hover:text-ink"
                      }`}
                    >
                      <span className="font-semibold">{preset.label}</span>{" "}
                      <span className="font-mono text-[10px] text-ink-3">{preset.modelId}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {provider === "opencode" && (
            <div className="sm:col-span-2 rounded-xl border border-line bg-paper p-3">
              <p className="text-[11px] leading-relaxed text-ink-2">
                OpenCode Go subscription plan (<span className="font-mono">{OPENCODE_GO_ENDPOINT}</span>). Automatically sends{" "}
                <span className="font-mono">x-opencode-session</span> per conversation unless overridden below.
              </p>
            </div>
          )}
          <div>
            <label htmlFor="m-slot" className="label">
              API key slot
            </label>
            <select id="m-slot" className="field" value={keySlotIndex} onChange={(e) => setKeySlotIndex(e.target.value)}>
              <option value="">Provider default</option>
              {(keySlots[provider] ?? []).map((isSet, index) => (
                <option key={index} value={index}>
                  {keySlotLabel(index)} — {isSet ? "set" : "not set"}
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-[12px] text-ink-3">
              Falls back to the default slot when the chosen one is empty.
            </p>
          </div>
          <div>
            <label htmlFor="m-ua" className="label">
              User-Agent override <span className="font-normal text-ink-3">optional</span>
            </label>
            <input
              id="m-ua"
              className="field font-mono text-[12px]"
              maxLength={180}
              placeholder={defaultUserAgent || DEFAULT_USER_AGENT}
              value={userAgent}
              onChange={(e) => setUserAgent(e.target.value)}
              aria-invalid={Boolean(fields.userAgent)}
            />
            {fields.userAgent && <p className="error-text">{fields.userAgent}</p>}
          </div>
          <div className="sm:col-span-2">
            <HeaderEditor idPrefix="m-new" headers={headers} onChange={setHeaders} error={fields.headers} disabled={busy} />
          </div>
        </div>
        {error && (
          <p role="alert" className="error-text">
            {error}
          </p>
        )}
        {added && (
          <p role="status" className="mt-2 text-[13px] font-medium text-mint-800">
            {added}
          </p>
        )}
        <button type="submit" className="btn btn-outline mt-4" disabled={busy}>
          <Plus size={15} aria-hidden="true" />
          {busy ? "Adding…" : "Add to catalogue"}
        </button>
      </form>
    </section>
  );
}

/** One catalogue row, expandable into its key slot, header and User-Agent settings. */
