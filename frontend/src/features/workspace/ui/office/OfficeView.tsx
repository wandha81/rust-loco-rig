"use client";

import OfficeScene from "./OfficeScene";
import { useOfficeView, type OfficeViewProps } from "./use-office-view";
import { useOfficeActions, type OfficeViewModel } from "./use-office-actions";
import { OfficeClock } from "./OfficeClock";
import { OfficeAside } from "./OfficeAside";
import { BOT_ALWAYS_ON, BOT_MOVEMENT } from "./office-walk-planning";

export default function OfficeView(props: OfficeViewProps) {
  const core = useOfficeView(props);
  const actions = useOfficeActions(core);
  const panel: OfficeViewModel = { ...core, ...actions };
  const { activeRoom, agents, chatAgent, ctxRef, dressCode, focus, officeLayout, onlineNames, onPresences, onWalkReturned, openScreen, pickAgent, pickArea, pickEmpty, pickRoom, selectedAgentId, simRef } = panel;
  return (
    <div className="flex flex-col lg:h-full lg:min-h-0 lg:flex-row">
      <section aria-label="3D office" className="relative flex flex-col bg-paper lg:min-h-0 lg:flex-1 lg:overflow-hidden">
        <OfficeClock panel={panel} />
        <div className="relative h-[50dvh] min-h-[360px] overflow-hidden sm:h-[58dvh] lg:h-auto lg:min-h-0 lg:flex-1">
        <OfficeScene
          agents={agents}
          layout={officeLayout}
          dressCodeStyle={dressCode?.style}
          simRef={simRef}
          ctxRef={ctxRef}
          selectedAgentId={selectedAgentId}
          chattingAgentId={chatAgent?.id ?? null}
          activeRoom={activeRoom}
          focus={focus}
          onPickAgent={pickAgent}
          onPickRoom={pickRoom}
          onPickEmpty={pickEmpty}
          onPickArea={pickArea}
          onPickScreen={openScreen}
          onWalkReturned={onWalkReturned}
          movement={BOT_MOVEMENT}
          alwaysOn={BOT_ALWAYS_ON}
          presenceUrl="/api/presence"
          onPresences={onPresences}
        />
        {/* Legend */}
        <div className="pointer-events-none absolute bottom-3 left-3 hidden rounded-xl border border-line bg-surface/90 px-3 py-2 backdrop-blur-xl text-[11px] font-medium text-ink-2 shadow-float sm:block">
          <ul className="flex items-center gap-3">
            {[
              ["bg-mint-500", "Working"],
              ["bg-lake-500", "Meeting"],
              ["bg-sun-500", "Meal"],
              ["bg-plum-500", "Overtime"],
            ].map(([dot, label]) => (
              <li key={label} className="flex items-center gap-1.5">
                <span className={`size-2 rounded-full ${dot}`} aria-hidden="true" />
                {label}
              </li>
            ))}
            {onlineNames.length > 0 && (
              <li className="flex items-center gap-1.5 font-semibold text-ink">
                <span className="size-2 rounded-full bg-lake-500" aria-hidden="true" />
                {onlineNames.length} {onlineNames.length === 1 ? "employee" : "employees"} on the floor
              </li>
            )}
          </ul>
          {dressCode && <p className="mt-1 font-semibold text-mint-800">Today: {dressCode.label}</p>}
          <p className="mt-1 text-ink-3">Drag to orbit · scroll to zoom · right-drag to pan</p>
        </div>
        </div>
      </section>
      <OfficeAside panel={panel} />
    </div>
  );
}
