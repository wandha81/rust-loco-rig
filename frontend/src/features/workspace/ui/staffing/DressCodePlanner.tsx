"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { removeDressCodeDay, saveDressCodeDay } from "@/features/workspace/server/actions";
import type { DressCodeDTO, DressCodeStyle } from "@/features/workspace";

const DRESS_STYLES: { value: DressCodeStyle; label: string }[] = [
  { value: "standard", label: "Standard office" },
  { value: "casual", label: "Casual" },
  { value: "formal", label: "Formal" },
  { value: "team_color", label: "Company colors" },
];

export default function DressCodePlanner({
  initialDays,
  today,
}: {
  initialDays: DressCodeDTO[];
  today: string;
}) {
  const router = useRouter();
  const [days, setDays] = useState(initialDays);
  const [date, setDate] = useState(today);
  const [label, setLabel] = useState("Casual Friday");
  const [style, setStyle] = useState<DressCodeStyle>("casual");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await saveDressCodeDay({ date, label, style });
      if (!result.ok) setMessage(result.error);
      else {
        setDays((current) =>
          [...current.filter((d) => d.date !== date), { date, label: label.trim(), style }].sort((a, b) =>
            a.date.localeCompare(b.date),
          ),
        );
        setMessage(`Dress code scheduled for ${date}.`);
        router.refresh();
      }
    } catch {
      setMessage("The dress code could not be saved. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(day: DressCodeDTO) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await removeDressCodeDay(day.date);
      if (!result.ok) setMessage(result.error);
      else {
        setDays((current) => current.filter((d) => d.date !== day.date));
        setMessage(`Removed dress code for ${day.date}.`);
        router.refresh();
      }
    } catch {
      setMessage("The dress code could not be removed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card p-5" aria-labelledby="dress-code-title">
      <h2 id="dress-code-title" className="font-display text-lg font-bold">
        Dress code calendar
      </h2>
      <p className="mt-1 text-[13px] leading-relaxed text-ink-2">
        Schedule a company-wide style for a work date. On that date the bots’ outfits update in the 3D office.
      </p>
      <form onSubmit={save} className="mt-4 grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="dress-date" className="label">
            Work date
          </label>
          <input
            id="dress-date"
            type="date"
            min={today}
            className="field"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            required
          />
        </div>
        <div>
          <label htmlFor="dress-style" className="label">
            Style
          </label>
          <select
            id="dress-style"
            className="field"
            value={style}
            onChange={(e) => setStyle(e.target.value as DressCodeStyle)}
          >
            {DRESS_STYLES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="dress-label" className="label">
            Calendar label
          </label>
          <input
            id="dress-label"
            className="field"
            maxLength={80}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="e.g. Client presentation"
            required
          />
        </div>
        <div className="sm:col-span-2 flex justify-end">
          <button
            type="submit"
            className="btn btn-primary"
            disabled={busy || !date || !label.trim()}
          >
            {busy ? "Saving…" : "Schedule dress code"}
          </button>
        </div>
      </form>
      {days.length > 0 && (
        <ul className="mt-4 divide-y divide-line border-t border-line">
          {days.map((day) => (
            <li key={day.date} className="flex items-center gap-3 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">{day.label}</span>
                <span className="block text-[12px] text-ink-3">
                  {day.date} · {DRESS_STYLES.find((s) => s.value === day.style)?.label ?? day.style}
                </span>
              </span>
              <button
                type="button"
                className="btn btn-sm btn-ghost text-clay-800"
                aria-label={`Remove dress code for ${day.date}`}
                onClick={() => void remove(day)}
                disabled={busy}
              >
                <Trash2 size={15} aria-hidden="true" /> Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {message && <p role="status" className="mt-3 text-[13px] text-ink-2">{message}</p>}
    </section>
  );
}
