"use client";

import { fmtDuration, fmtMin } from "@/features/workspace";
import type { AgentEditorState } from "./use-agent-editor";

const OVERTIME = [0, 60, 90, 120, 180, 240];

export function AgentEditorSchedule({ editor }: { editor: AgentEditorState }) {
  const { agent, breakStart, breakfast, fieldErr, fields, onPost, overtime, preview, setBreakStart, setBreakfast, setOvertime, setShiftStart, setSmoker, setVenue, shiftStart, smoker, touch, venue } = editor;
  return (
    <>
      {onPost ? (
        <div className="rounded-2xl border border-line bg-paper p-4 text-sm leading-relaxed text-ink-2">
          <p className="font-semibold text-ink">Always on post</p>
          {agent.name} stays at the {agent.tier === "security" ? "front door" : "reception desk"} around the clock, so
          there is no shift to schedule.
        </div>
      ) : (
        <fieldset>
          <legend className="label">Working day</legend>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="a-start" className="mb-1.5 block text-[12px] font-medium text-ink-3">
                Shift starts
              </label>
              <input
                id="a-start"
                type="time"
                step={300}
                className="field font-mono"
                value={shiftStart}
                onChange={(e) => {
                  setShiftStart(e.target.value);
                  touch();
                }}
                aria-invalid={Boolean(fields.shiftStartMin)}
                aria-describedby={fields.shiftStartMin ? "a-start-err" : undefined}
              />
            </div>
            <div>
              <label htmlFor="a-break" className="mb-1.5 block text-[12px] font-medium text-ink-3">
                Midday break starts
              </label>
              <input
                id="a-break"
                type="time"
                step={300}
                className="field font-mono"
                value={breakStart}
                onChange={(e) => {
                  setBreakStart(e.target.value);
                  touch();
                }}
                aria-invalid={Boolean(fields.breakStartMin)}
                aria-describedby={fields.breakStartMin ? "a-break-err" : undefined}
              />
            </div>
          </div>
          {fieldErr("shiftStartMin", "a-start-err")}
          {fieldErr("breakStartMin", "a-break-err")}

          <p className="mt-3 rounded-xl bg-mint-50 px-3.5 py-3 text-[13px] leading-relaxed text-mint-900">
            {preview ? (
              <>
                <span className="font-mono font-semibold">
                  {fmtMin(preview.start)}–{fmtMin(preview.end)}
                </span>{" "}
                · {fmtDuration(agent.workMinutes)} of work + {fmtDuration(agent.breakMinutes)} break (
                {fmtMin(preview.breakStart)}–{fmtMin(preview.breakEnd)})
                {overtime > 0 ? ` · dinner, then overtime until ${fmtMin(preview.leave)}` : ""}
              </>
            ) : (
              "Enter both times to preview the day."
            )}
          </p>

          <div className="mt-4 grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="a-ot" className="mb-1.5 block text-[12px] font-medium text-ink-3">
                Overtime
              </label>
              <select
                id="a-ot"
                className="field"
                value={overtime}
                onChange={(e) => {
                  setOvertime(Number(e.target.value));
                  touch();
                }}
              >
                {OVERTIME.map((m) => (
                  <option key={m} value={m}>
                    {m === 0 ? "None" : `${fmtDuration(m)} after dinner`}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="a-venue" className="mb-1.5 block text-[12px] font-medium text-ink-3">
                Lunch at
              </label>
              <select
                id="a-venue"
                className="field"
                value={venue}
                onChange={(e) => {
                  setVenue(e.target.value === "restaurant" ? "restaurant" : "cafeteria");
                  touch();
                }}
              >
                <option value="cafeteria">Cafeteria</option>
                <option value="restaurant">Restaurant</option>
              </select>
            </div>
          </div>

          <div className="mt-4 space-y-1">
            {(
              [
                ["a-breakfast", "Breakfast in the cafeteria", "Arrives 30 minutes before the shift", breakfast, setBreakfast],
                ["a-smoker", "Smoke breaks", "Two short visits to the smoking area", smoker, setSmoker],
              ] as const
            ).map(([id, label, hint, value, set]) => (
              <label key={id} htmlFor={id} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-1 py-1.5 hover:bg-paper">
                <input
                  id={id}
                  type="checkbox"
                  className="size-5 shrink-0 accent-[#1b966b]"
                  checked={value}
                  onChange={(e) => {
                    set(e.target.checked);
                    touch();
                  }}
                />
                <span>
                  <span className="block text-sm font-semibold">{label}</span>
                  <span className="block text-[12px] text-ink-3">{hint}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
    </>
  );
}
