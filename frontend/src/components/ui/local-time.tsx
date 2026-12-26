"use client";

import { useMounted } from "./use-mounted";

/** Renders a timestamp in the viewer's own timezone, only after hydration so server and client never disagree. */
export function LocalTime({ iso, mode = "time" }: { iso: string; mode?: "time" | "datetime" }) {
  const mounted = useMounted();
  if (!mounted) return <time dateTime={iso}>&nbsp;</time>;
  const d = new Date(iso);
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (mode === "time") return <time dateTime={iso}>{time}</time>;
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const day = sameDay ? "Today" : d.toLocaleDateString([], { month: "short", day: "numeric" });
  return (
    <time dateTime={iso}>
      {day}, {time}
    </time>
  );
}
