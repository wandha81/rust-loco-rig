"use client";

import { PROVIDERS, PROVIDER_LABEL } from "@/shared/model";
import { keySlotLabel } from "./agent-console-vocab";
import type { AgentEditorState } from "./use-agent-editor";

export function AgentEditorModel({ editor }: { editor: AgentEditorState }) {
  const { agent, connections, model, modelId, models, setModelId, touch } = editor;
  return (
    <div>
      <label htmlFor="a-model" className="label">
        AI model
      </label>
      <select
        id="a-model"
        className="field"
        value={modelId ?? ""}
        onChange={(e) => {
          setModelId(e.target.value ? Number(e.target.value) : null);
          touch();
        }}
      >
        <option value="">No model (local assistant only)</option>
        {PROVIDERS.map((p) => {
          const list = models.filter((m) => m.provider === p);
          if (!list.length) return null;
          return (
            <optgroup key={p} label={`${PROVIDER_LABEL[p]}${connections[p] ? "" : " (no key set)"}`}>
              {list.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label} ({m.modelId})
                </option>
              ))}
            </optgroup>
          );
        })}
      </select>
      <p className="mt-2 text-[13px] leading-relaxed text-ink-2">
        {!model
          ? `${agent.name} will answer from the workspace records through the local assistant.`
          : connections[model.provider]
            ? `${PROVIDER_LABEL[model.provider]} is connected${model.keySlotIndex === null ? "" : ` via ${keySlotLabel(model.keySlotIndex)}`}, so ${agent.name} answers with ${model.label}.`
            : `${PROVIDER_LABEL[model.provider]} has no key configured for this model yet. ${agent.name} answers through the local assistant.`}
      </p>
    </div>
  );
}
