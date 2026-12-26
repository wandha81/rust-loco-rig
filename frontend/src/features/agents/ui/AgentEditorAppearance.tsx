"use client";

import { RotateCcw, Upload } from "lucide-react";
import { AVATAR_LOOKS, GENDERS, resolveAvatar } from "@/shared/avatar";
import { clearBotModelOverride, setBotModelOverride } from "@/features/agents/ui/bot-model-store";
import AvatarPreview from "./AvatarPreview";
import type { AgentEditorState } from "./use-agent-editor";

export function AgentEditorAppearance({ editor, dressStyle }: { editor: AgentEditorState; dressStyle?: string }) {
  const { accent, agent, avatar, customModel, draft, fileInputRef, gender, hairColor, modelUploadError, setAccent, setAvatar, setGender, setHairColor, setModelUploadError, setShirtColor, shirtColor, touch } = editor;
  return (
    <fieldset className="card p-4">
      <legend className="label px-2">Appearance</legend>
      <div className="flex flex-wrap items-start gap-4">
        <AvatarPreview agent={draft} style={dressStyle} />
        <div className="grid min-w-[200px] flex-1 gap-3">
          <label className="label">
            Gender
            <select className="field" value={gender} onChange={(e) => { setGender(e.target.value); touch(); }}>
              {Object.entries(GENDERS).map(([id, label]) => (
                <option key={id} value={id}>{label}</option>
              ))}
            </select>
          </label>
          <label className="label">
            Voxel look
            <select className="field" value={avatar} onChange={(e) => { setAvatar(e.target.value); touch(); }}>
              <option value="">Automatic · {resolveAvatar({ ...draft, avatar: "" }).label}</option>
              {avatar && !AVATAR_LOOKS.some((l) => l.id === avatar) && (
                <option value={avatar}>Unavailable look — choose a replacement</option>
              )}
              {AVATAR_LOOKS.map((l) => (
                <option key={l.id} value={l.id}>{l.label}</option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-3 gap-2 pt-1">
            <label className="flex flex-col gap-1 text-[12px] font-medium text-ink-2">
              <span>Shirt</span>
              <span className="flex items-center gap-1.5 rounded-lg border border-line bg-surface px-1.5 py-1">
                <input
                  type="color"
                  aria-label="Shirt colour"
                  value={shirtColor}
                  onChange={(e) => { setShirtColor(e.target.value); touch(); }}
                  className="h-6 w-7 cursor-pointer rounded border-0 bg-transparent p-0"
                />
                <span className="truncate font-mono text-[10px] text-ink-3">{shirtColor}</span>
              </span>
            </label>
            <label className="flex flex-col gap-1 text-[12px] font-medium text-ink-2">
              <span>Hair</span>
              <span className="flex items-center gap-1.5 rounded-lg border border-line bg-surface px-1.5 py-1">
                <input
                  type="color"
                  aria-label="Hair colour"
                  value={hairColor}
                  onChange={(e) => { setHairColor(e.target.value); touch(); }}
                  className="h-6 w-7 cursor-pointer rounded border-0 bg-transparent p-0"
                />
                <span className="truncate font-mono text-[10px] text-ink-3">{hairColor}</span>
              </span>
            </label>
            <label className="flex flex-col gap-1 text-[12px] font-medium text-ink-2">
              <span>Tie</span>
              <span className="flex items-center gap-1.5 rounded-lg border border-line bg-surface px-1.5 py-1">
                <input
                  type="color"
                  aria-label="Tie colour"
                  value={accent}
                  onChange={(e) => { setAccent(e.target.value); touch(); }}
                  className="h-6 w-7 cursor-pointer rounded border-0 bg-transparent p-0"
                />
                <span className="truncate font-mono text-[10px] text-ink-3">{accent}</span>
              </span>
            </label>
          </div>
          {dressStyle && dressStyle !== "standard" && (
            <p className="text-[11px] text-mint-800">
              Today&apos;s dress code ({dressStyle.replace("_", " ")}) overrides shirt colour in the 3D office.
            </p>
          )}

          <div className="border-t border-line pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-ink-2">
                3D model:{" "}
                <span className="font-mono text-[11px] text-ink">
                  {customModel
                    ? customModel.fileName
                    : gender === "feminine"
                      ? "voxel_bot_feminine.glb"
                      : "voxel_bot.glb"}
                </span>
              </span>
              <div className="flex items-center gap-1.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".glb,.gltf"
                  className="sr-only"
                  aria-label={`Upload custom GLB for ${agent.name}`}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (!file) return;
                    try {
                      setBotModelOverride(agent.id, file);
                      setModelUploadError("");
                    } catch (err) {
                      setModelUploadError(err instanceof Error ? err.message : "Could not load file.");
                    }
                  }}
                />
                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload size={13} aria-hidden="true" />
                  Upload .glb
                </button>
                {customModel && (
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => {
                      clearBotModelOverride(agent.id);
                      setModelUploadError("");
                    }}
                  >
                    <RotateCcw size={13} aria-hidden="true" />
                    Reset
                  </button>
                )}
              </div>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-ink-3">
              Session-only in browser memory (lost on reload). Clips matching Idle, Walk, Talk and Typing play automatically; custom models scale to 1.6 m.
            </p>
            {modelUploadError && <p className="error-text mt-1">{modelUploadError}</p>}
          </div>
        </div>
      </div>
    </fieldset>
  );
}
