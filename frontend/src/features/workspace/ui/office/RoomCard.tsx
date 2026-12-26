"use client";

import { MessageCircle, ShieldCheck } from "lucide-react";
import { Chip } from "@/components/ui";
import { ROOMS, type OfficeObjectHref } from "@/features/workspace";
import { fmtMin, planShift, type Activity } from "@/features/workspace";
import type { AgentRosterDTO } from "@/features/agents";
import type { ProjectDTO } from "@/features/projects";
import { ActionRow, AgentRow, ScreenShortcut } from "./office-rows";
import { STAFF_TIERS } from "./office-view-shared";
import { PanelHeader } from "./panel-shared";

function mealWindows(roomKey: string, agents: AgentRosterDTO[]): string[] {
  const staff = agents.filter((a) => STAFF_TIERS.includes(a.tier));
  const range = (from: number[], to: number[]) => (from.length ? `${fmtMin(Math.min(...from))}–${fmtMin(Math.max(...to))}` : null);
  const out: string[] = [];
  if (roomKey === "cafeteria") {
    const early = staff.filter((a) => a.breakfast).map(planShift);
    const b = range(early.map((s) => s.arrive), early.map((s) => s.start));
    if (b) out.push(`Breakfast ${b}`);
  }
  if (roomKey === "cafeteria" || roomKey === "restaurant") {
    const lunch = staff.filter((a) => a.lunchVenue === roomKey).map(planShift);
    const l = range(lunch.map((s) => s.breakStart), lunch.map((s) => s.breakEnd));
    if (l) out.push(`Lunch ${l}`);
  }
  if (roomKey === "restaurant") {
    const late = staff.filter((a) => a.overtimeMinutes > 0).map(planShift);
    const d = range(late.map((s) => s.end), late.map((s) => s.dinnerEnd));
    if (d) out.push(`Overtime dinner ${d}`);
  }
  return out;
}

/**
 * The keyboard-reachable twin of clicking a dashboard screen in the 3D scene. A WebGL surface is
 * not focusable, so any room holding a `large_tv` also gets a plain button that opens the same page.
 */

export function RoomCard({
  roomKey,
  agents,
  acts,
  projects,
  guard,
  concierge,
  screenHrefs,
  onBack,
  onPickAgent,
  onGuard,
  onChat,
  onScrum,
  onOpenScreen,
  onBook,
}: {
  roomKey: string;
  agents: AgentRosterDTO[];
  acts: Map<number, Activity>;
  projects: ProjectDTO[];
  guard: AgentRosterDTO | null;
  concierge: AgentRosterDTO | null;
  /** The pages this room's dashboard screens open; empty when it has none. */
  screenHrefs: OfficeObjectHref[];
  onBack: () => void;
  onPickAgent: (id: number) => void;
  onGuard: () => void;
  onChat: (id: number) => void;
  onScrum: (id: number) => void;
  onOpenScreen: (href: OfficeObjectHref) => void;
  /** Opens the meeting form with this room pre-selected; the server supplies the caller. */
  onBook?: () => void;
}) {
  const room = ROOMS[roomKey];
  const here = agents.filter((a) => {
    const act = acts.get(a.id);
    if (!act || act.kind === "off") return false;
    return act.room === roomKey || (roomKey === "lobby" && act.room === "gate");
  });
  const windows = mealWindows(roomKey, agents);
  const assigned = agents.filter((a) => a.room === roomKey && STAFF_TIERS.includes(a.tier)).length;

  return (
    <div>
      <PanelHeader onBack={onBack}>
        <p className="eyebrow">Room</p>
        <h2 className="truncate font-display text-lg leading-tight font-bold">{room.name}</h2>
      </PanelHeader>
      <div className="space-y-6 p-5">
        <p className="text-[15px] leading-relaxed text-ink-2">{room.blurb}</p>

        {windows.length > 0 && (
          <ul className="flex flex-wrap gap-1.5">
            {windows.map((w) => (
              <li key={w}>
                <Chip tone="sun">{w}</Chip>
              </li>
            ))}
          </ul>
        )}

        {roomKey !== "scrum" && screenHrefs.length > 0 && <ScreenShortcut hrefs={screenHrefs} onOpen={onOpenScreen} />}

        {roomKey === "lobby" && (
          <div className="space-y-2">
            {guard && (
              <ActionRow icon={<ShieldCheck size={20} aria-hidden="true" />} title="Check in a visitor" sub={`Talk to ${guard.name} at the front door`} onClick={onGuard} />
            )}
            {concierge && (
              <ActionRow icon={<MessageCircle size={20} aria-hidden="true" />} title={`Ask ${concierge.name}`} sub="The concierge answers visitor questions" onClick={() => onChat(concierge.id)} />
            )}
          </div>
        )}

        {roomKey === "scrum" && (
          <section>
            <h3 className="eyebrow mb-2.5">Daily stand-ups</h3>
            {projects.length === 0 ? (
              <p className="text-sm text-ink-2">No projects have a stand-up scheduled.</p>
            ) : (
              <ul className="divide-y divide-line rounded-2xl border border-line">
                {projects.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold">{p.name}</span>
                      <span className="block font-mono text-[12px] text-ink-3">
                        {fmtMin(p.standupMin)} · {p.memberIds.length} bots
                      </span>
                    </span>
                    <button type="button" className="btn btn-sm btn-outline shrink-0" onClick={() => onScrum(p.id)}>
                      Call now
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {screenHrefs.length > 0 && (
              <div className="mt-5">
                <ScreenShortcut hrefs={screenHrefs} onOpen={onOpenScreen} />
              </div>
            )}
          </section>
        )}

        {onBook && here.length > 0 && (
          <section>
            <h3 className="eyebrow mb-1.5">Book this room</h3>
            <p className="mb-2 text-[12px] leading-relaxed text-ink-3">
              The server resolves the convenor from the acting view; invitees are checked against that bot&apos;s rung on the server.
            </p>
            <button type="button" className="btn btn-outline w-full" onClick={onBook}>
              Open meeting form
            </button>
          </section>
        )}

        <section>
          <h3 className="eyebrow mb-1.5">Here now · {acts.size ? here.length : "–"}</h3>
          {here.length ? (
            <ul>
              {here.map((a) => (
                <li key={a.id}>
                  <AgentRow agent={a} activity={acts.get(a.id)} onClick={() => onPickAgent(a.id)} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-2xl border border-dashed border-line-2 p-4 text-sm leading-relaxed text-ink-2">
              Nobody is in the {room.name.toLowerCase()} at this time
              {assigned ? `. ${assigned} ${assigned === 1 ? "bot has a desk" : "bots have desks"} here.` : "."} Drag the
              office clock to see it at another hour.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}

/* ---------- rooms added on the floor plan ---------- */

/**
 * A user-added room has no fixed definition in `ROOMS`, so it gets a light card:
 * who is in it now and a shortcut to book a meeting there.
 */
