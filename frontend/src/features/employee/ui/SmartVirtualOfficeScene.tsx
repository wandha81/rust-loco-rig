"use client";

import { useSmartOfficeScene } from "./use-smart-office-scene";
import { useSmartOfficeActions } from "./use-smart-office-actions";
import { SmartOfficeFloorplan } from "./SmartOfficeFloorplan";
import { SmartOfficeControls } from "./SmartOfficeControls";
import { SmartOfficeContextMenu } from "./SmartOfficeContextMenu";
import { SmartOfficeInspector } from "./SmartOfficeInspector";
import { SmartOfficeScreenDialog } from "./SmartOfficeScreenDialog";
import type { Props } from "./smart-office-types";

export default function SmartVirtualOfficeScene(props: Props) {
  const core = useSmartOfficeScene(props);
  const actions = useSmartOfficeActions(core);
  const panel = { ...core, ...actions };
  const { editorMode, error, failed, floorplanView, hostRef, inspectorOpen, message } = panel;
  return (
    <div className="absolute inset-0 overflow-hidden bg-[#dfece7]" aria-label="Private smart workstation virtual office">
    <div
      ref={hostRef}
      aria-label={editorMode && floorplanView === "2d" ? "Live 3D preview of the private floorplan" : undefined}
      className={`absolute touch-none ${editorMode && floorplanView === "2d" ? "z-[15] overflow-hidden rounded-2xl border border-line bg-surface shadow-float" : "inset-0 z-0"}`}
      style={editorMode && floorplanView === "2d" ? {
        right: "1rem",
        top: inspectorOpen ? "calc(min(50dvh, 30rem) + 2rem)" : "7rem",
        bottom: "4rem",
        width: "max(9rem, min(38vw, 480px))",
      } : undefined}
    />
      <SmartOfficeFloorplan panel={panel} />
    {failed && !(editorMode && floorplanView === "2d") ? <div className="absolute inset-0 z-30 grid place-items-center bg-paper/90 p-8 text-center"><div><p className="font-display text-xl font-bold">Your private room needs WebGL</p><p className="mt-2 max-w-sm text-sm text-ink-2">The workstation panels still work; enable WebGL or use a supported browser to view the 3D room.</p></div></div> : null}
    {editorMode ? <a href="/smart-workstation" className="absolute left-4 top-4 z-30 rounded-xl border border-white/70 bg-paper/95 px-3 py-2 text-xs font-bold text-ink shadow-float">← Back to workstation</a> : <a href="/smart-workstation/floorplan" className="absolute left-4 top-20 z-20 rounded-xl border border-white/70 bg-paper/95 px-3 py-2 text-[11px] font-bold text-ink shadow-float">Open floorplan editor ↗</a>}
      <SmartOfficeControls panel={panel} />
      <SmartOfficeContextMenu panel={panel} />
      <SmartOfficeInspector panel={panel} />
      <SmartOfficeScreenDialog panel={panel} />
    {message || error ? <div className={`absolute bottom-16 left-4 z-20 rounded-lg px-3 py-2 text-[11px] font-semibold shadow-float ${error ? "bg-clay-100 text-clay-800" : "bg-ink/85 text-white"}`} role={error ? "alert" : "status"}>{error || message}</div> : null}
    </div>
  );
}
