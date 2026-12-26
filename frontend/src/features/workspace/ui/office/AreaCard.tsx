"use client";

import { Chip } from "@/components/ui";
import type { CustomRoomPlacement, OfficeObjectHref } from "@/features/workspace";
import type { Activity } from "@/features/workspace";
import type { AgentRosterDTO } from "@/features/agents";
import { AgentRow, ScreenShortcut } from "./office-rows";
import { PanelHeader } from "./panel-shared";

export function AreaCard({
  area,
  agents,
  acts,
  screenHrefs,
  onBack,
  onPickAgent,
  onOpenScreen,
  onBook,
}: {
  area: CustomRoomPlacement | null;
  agents: AgentRosterDTO[];
  acts: Map<number, Activity>;
  /** The pages this room's dashboard screens open; empty when it has none. */
  screenHrefs: OfficeObjectHref[];
  onBack: () => void;
  onPickAgent: (id: number) => void;
  onOpenScreen: (href: OfficeObjectHref) => void;
  onBook: (target: { room: string }) => void;
}) {
  const here = area
    ? agents.filter((agent) => {
        const act = acts.get(agent.id);
        return act && act.kind !== "off" && act.room === area.id;
      })
    : [];
  return (
    <div>
      <PanelHeader onBack={onBack}>
        <p className="eyebrow">Added room</p>
        <h2 className="truncate font-display text-lg leading-tight font-bold">{area?.name ?? "Room removed"}</h2>
      </PanelHeader>
      <div className="space-y-6 p-5">
        {!area ? (
          <p className="text-sm leading-relaxed text-ink-2">
            This room was removed from the floor plan. Rooms are managed on the floor-plan page.
          </p>
        ) : (
          <>
            <p className="text-[15px] leading-relaxed text-ink-2">
              {area.width.toFixed(1)} × {area.depth.toFixed(1)} m room added by the CEO. Meetings can be booked here, and
              bots walk in through the door on the {area.doorSide} wall.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {(area.walls ? (["north", "south", "east", "west"] as const).map((side) => `${side}: ${area.walls?.[side] ?? "solid"}`) : ["All walls solid"]).map((label) => (
                <Chip key={label}>{label}</Chip>
              ))}
            </div>
            <section>
              <h3 className="eyebrow mb-1.5">Here now · {here.length}</h3>
              {here.length ? (
                <ul>
                  {here.map((agent) => (
                    <li key={agent.id}>
                      <AgentRow agent={agent} activity={acts.get(agent.id)} onClick={() => onPickAgent(agent.id)} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rounded-2xl border border-dashed border-line-2 p-4 text-sm leading-relaxed text-ink-2">
                  Nobody is in this room at this time.
                </p>
              )}
            </section>
            {screenHrefs.length > 0 && <ScreenShortcut hrefs={screenHrefs} onOpen={onOpenScreen} />}
            <section>
              <h3 className="eyebrow mb-1.5">Book a meeting here</h3>
              <p className="mb-2 text-[12px] leading-relaxed text-ink-3">
                The server resolves the convenor from the acting view; the caller identity is not sent by the browser.
              </p>
              <button type="button" className="btn btn-outline w-full" onClick={() => onBook({ room: area.id })}>
                Open meeting form
              </button>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
