"use client";

import { isSafeSmartDisplayUrl } from "@/features/employee/domain/workstation-preferences";
import { ITEM_LABELS } from "./smart-office-types";
import type { SmartDisplayContent } from "@/features/employee";
import type { SmartOfficeSceneModel } from "./use-smart-office-actions";

export function SmartOfficeScreenDialog({ panel }: { panel: SmartOfficeSceneModel }) {
  const { draft, error, saveDisplay, saving, screenItem, setDraft, setScreenItem } = panel;
  return (
    <>
    {screenItem ? <div className="absolute inset-0 z-40 grid place-items-center bg-ink/40 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setScreenItem(null); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="room-display-heading" className="w-full max-w-2xl rounded-2xl border border-line bg-paper p-5 shadow-float">
        <div className="flex items-start justify-between gap-4"><div><h2 id="room-display-heading" className="font-display text-lg font-bold text-ink">Set {ITEM_LABELS[screenItem.type]} content</h2><p className="mt-1 text-xs text-ink-3">Use passive HTML/Mermaid or embed an HTTP(S) page in an isolated sandbox. Some sites block embedding or require sign-in.</p></div><button type="button" onClick={() => setScreenItem(null)} className="rounded-lg px-2 py-1 text-sm text-ink-3 hover:bg-surface-2" aria-label="Close display editor">×</button></div>
        <label className="mt-4 block text-xs font-semibold text-ink-2">Content format
          <select value={draft.kind} disabled={saving} onChange={(event) => setDraft({ ...draft, kind: event.target.value as SmartDisplayContent["kind"] })} className="mt-1 block w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink"><option value="html">HTML page (passive)</option><option value="url">Website URL</option><option value="mermaid">Mermaid diagram</option></select>
        </label>
        {draft.kind === "url" ? <label className="mt-3 block text-xs font-semibold text-ink-2">Page URL
          <input type="url" value={draft.content} disabled={saving} onChange={(event) => setDraft({ ...draft, content: event.target.value })} maxLength={2_048} spellCheck={false} className="mt-1 block w-full rounded-lg border border-line bg-surface px-3 py-2 font-mono text-xs text-ink" placeholder="https://example.com/dashboard" />
        </label> : <label className="mt-3 block text-xs font-semibold text-ink-2">{draft.kind === "html" ? "HTML document or fragment" : "Mermaid source"}
          <textarea value={draft.content} disabled={saving} onChange={(event) => setDraft({ ...draft, content: event.target.value })} rows={12} maxLength={20_000} spellCheck={false} className="mt-1 block w-full resize-y rounded-lg border border-line bg-surface px-3 py-2 font-mono text-xs text-ink" placeholder={draft.kind === "html" ? "<h1>Welcome</h1>" : "flowchart LR\n  A[Idea] --> B[Outcome]"} />
        </label>}
        <p className="mt-1 text-right text-[10px] text-ink-3">{draft.content.length.toLocaleString()} / {draft.kind === "url" ? "2,048" : "20,000"} characters</p>
        <p className="mt-2 rounded-lg bg-surface-2 px-3 py-2 text-[10px] leading-relaxed text-ink-3">HTML is script-free and network-restricted. URL pages may run scripts only inside an isolated sandbox without same-origin access, forms, popups, or top-level navigation. The destination site controls whether embedding is allowed. Mermaid diagrams render with strict security settings.</p>
        {error ? <p role="alert" className="mt-2 text-xs font-semibold text-clay-800">{error}</p> : null}
        <div className="mt-4 flex justify-end gap-2"><button type="button" disabled={saving} onClick={() => setScreenItem(null)} className="rounded-lg border border-line px-3 py-2 text-xs font-semibold text-ink-2">Cancel</button><button type="button" disabled={saving || draft.content.length > (draft.kind === "url" ? 2_048 : 20_000) || (draft.kind === "url" && !isSafeSmartDisplayUrl(draft.content))} onClick={() => void saveDisplay()} className="rounded-lg bg-ink px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{saving ? "Saving…" : "Save screen"}</button></div>
      </section>
    </div> : null}
    </>
  );
}
