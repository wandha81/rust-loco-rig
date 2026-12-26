"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { updateOfficeLayout } from "@/features/workspace/server/actions";
import { roomWorkstationLabel, slotCount, workstationRoomKeys, type OfficeLayoutConfig } from "@/features/workspace";
import type { AgentRosterDTO } from "../domain/roster-dto";

const STAFF_ROSTER = (agents: AgentRosterDTO[]) =>
  agents.filter((a) => a.tier === "c_level" || a.tier === "management" || a.tier === "employee");

export default function OfficeLayoutCard({ agents, layout }: { agents: AgentRosterDTO[]; layout: OfficeLayoutConfig }) {
  const router = useRouter();
  const staff = STAFF_ROSTER(agents);
  // A room's capacity is its workstation count, edited on /floorplan.
  const roomKeys = workstationRoomKeys(layout);
  const seats = Object.fromEntries(roomKeys.map((room) => [room, slotCount(layout, room)]));
  const seatRooms = roomKeys.filter((room) => seats[room] > 0);
  const [rooms, setRooms] = useState<Record<number, string>>(() =>
    Object.fromEntries(staff.map((a) => [a.id, roomKeys.includes(a.room) ? a.room : (seatRooms[0] ?? "employees")])),
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const counts = roomKeys.reduce(
    (out, room) => {
      out[room] = staff.filter((a) => rooms[a.id] === room).length;
      return out;
    },
    {} as Record<string, number>,
  );
  const over = roomKeys.filter((room) => counts[room] > seats[room]);
  const full = over.length > 0;
  const dirty = staff.some((a) => rooms[a.id] !== a.room);

  async function save() {
    if (busy || !dirty || full || !seatRooms.length) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await updateOfficeLayout(staff.map((a) => ({ agentId: a.id, room: rooms[a.id] })));
      if (!result.ok) setMessage(result.error);
      else {
        setMessage("Office seating plan saved.");
        router.refresh();
      }
    } catch {
      setMessage("The seating plan could not be saved. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card p-5" aria-labelledby="office-layout-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="office-layout-title" className="font-display text-lg font-bold">
            Office layout
          </h2>
          <p className="mt-1 max-w-xl text-[13px] leading-relaxed text-ink-2">
            Move staff between rooms that have workstations. A room&apos;s capacity is the number of workstations saved
            on its floor plan, and a bot takes the next free one in roster order.
          </p>
        </div>
        <Link href="/floorplan" className="btn btn-sm btn-outline shrink-0">
          Add or remove workstations
        </Link>
      </div>
      {!seatRooms.length ? (
        <p role="alert" className="mt-4 rounded-xl bg-clay-50 px-3 py-2.5 text-[13px] text-clay-800">
          No room has a workstation, so nobody can be seated. Add workstations to a room on the floor plan first.
        </p>
      ) : (
        <div className="mt-4 space-y-2">
          {staff.map((a) => (
            <label
              key={a.id}
              className="grid grid-cols-[minmax(0,1fr)_minmax(150px,0.9fr)] items-center gap-3 rounded-xl border border-line px-3 py-2"
            >
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">{a.name}</span>
                <span className="block truncate text-[12px] text-ink-3">{a.title}</span>
              </span>
              <select
                className="field py-2 text-[13px]"
                aria-label={`${a.name} office zone`}
                value={rooms[a.id]}
                onChange={(e) => setRooms((current) => ({ ...current, [a.id]: e.target.value }))}
              >
                {seatRooms.map((room) => (
                  <option key={room} value={room}>
                    {roomWorkstationLabel(layout, room)} · {seats[room]} {seats[room] === 1 ? "seat" : "seats"}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {roomKeys.map((room) => (
          <span
            key={room}
            className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${counts[room] > seats[room] ? "bg-clay-50 text-clay-800" : "bg-paper text-ink-2"}`}
          >
            {roomWorkstationLabel(layout, room)} {counts[room]}/{seats[room]}
          </span>
        ))}
      </div>
      {full && (
        <p role="alert" className="mt-2 text-[13px] text-clay-800">
          {over
            .map(
              (room) =>
                `There ${seats[room] === 1 ? "is 1 workstation" : `are ${seats[room]} workstations`} in ${roomWorkstationLabel(layout, room)} but this plan seats ${counts[room]} bots there.`,
            )
            .join(" ")}{" "}
          Move a bot, or add workstations on the floor plan.
        </p>
      )}
      <div className="mt-4 flex items-center justify-between gap-3 border-t border-line pt-4">
        <p role="status" className="text-[13px] text-ink-2">
          {message || (dirty ? "Unsaved seating changes" : "Layout is up to date")}
        </p>
        <button
          type="button"
          className="btn btn-primary shrink-0"
          onClick={() => void save()}
          disabled={busy || !dirty || full || !seatRooms.length}
        >
          {busy ? "Saving…" : "Save layout"}
        </button>
      </div>
    </section>
  );
}
