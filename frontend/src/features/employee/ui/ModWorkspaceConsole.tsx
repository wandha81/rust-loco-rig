"use client";

import { useModWorkspace } from "./use-mod-workspace";
import type { Props } from "./mod-workspace-types";
import { ModWorkspaceHeader } from "./ModWorkspaceHeader";
import { ModWorkspaceLeftAside, ModWorkspaceRightAside } from "./ModWorkspaceAsides";
import { ModWorkspaceBottomBar } from "./ModWorkspaceBottomBar";
import { ModWidgetPlanDialog } from "./ModWidgetPlanDialog";
import { ModReportDialog } from "./ModReportDialog";
import { ModMapDialog } from "./ModMapDialog";

export default function ModWorkspaceConsole(props: Props) {
  const panel = useModWorkspace(props);
  const { hostRef, webglFailed, workspacePalette } = panel;
  return (
  <main className="relative h-dvh w-full overflow-hidden font-mono selection:bg-cyan-300/30" style={{ backgroundColor: workspacePalette.background, color: workspacePalette.text }}>
    <div ref={hostRef} className="absolute inset-0 z-0 touch-none" aria-label="Interactive 3D widget-plan table; widgets lie flat until selected" />
    <div className="pointer-events-none absolute inset-0 z-[1]" style={{ backgroundImage: workspacePalette.light ? "radial-gradient(ellipse at center, transparent 28%, rgba(90,100,140,.05) 78%, rgba(50,55,85,.17) 100%)" : "radial-gradient(ellipse at center, transparent 20%, rgba(1,7,14,.24) 78%, rgba(1,5,11,.7) 100%)" }} />
    <div className="pointer-events-none absolute inset-0 z-[1] opacity-[.12]" style={{ backgroundImage: `linear-gradient(${workspacePalette.grid} 1px, transparent 1px)`, backgroundSize: "100% 5px" }} />      <ModWorkspaceHeader panel={panel} />
      <ModWorkspaceLeftAside panel={panel} />
      <ModWorkspaceRightAside panel={panel} />
      <ModWorkspaceBottomBar panel={panel} />

    {webglFailed ? <div className="pointer-events-none absolute inset-x-0 bottom-24 top-20 z-[2] flex items-center justify-center px-4"><div className="rounded-xl border border-amber-200/20 bg-[#071323]/90 px-4 py-3 text-center text-[10px] text-amber-100/80 backdrop-blur-xl">WebGL is unavailable; your widget plan and live telemetry controls remain available.</div></div> : null}

      <ModWidgetPlanDialog panel={panel} />
      <ModReportDialog panel={panel} />
      <ModMapDialog panel={panel} />
    </main>
  );
}
