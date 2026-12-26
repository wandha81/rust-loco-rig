"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";

/**
 * Background data updates for a server-rendered page.
 *
 * `router.refresh()` asks Next.js to fetch a fresh RSC payload for the current route in the
 * background. It is not a browser reload: client components keep their state, scroll and
 * focus are preserved, and only the server-rendered data is replaced. That is what lets the
 * queue pages stay current without the operator hitting refresh.
 *
 * Polling pauses while the tab is hidden and resumes immediately when it becomes visible.
 * A refresh in flight blocks the next tick, so a slow database read cannot pile up requests.
 */
export function LiveRefresh({
  intervalMs = 15_000,
  className = "",
}: {
  /** How often to fetch fresh server data while the page is visible. */
  intervalMs?: number;
  className?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const pendingRef = useRef(false);

  useEffect(() => {
    pendingRef.current = pending;
  }, [pending]);

  const refreshNow = () => {
    if (pendingRef.current) return;
    startTransition(() => {
      router.refresh();
      setLastUpdated(Date.now());
    });
  };

  useEffect(() => {
    let cancelled = false;

    const tick = () => {
      if (cancelled || document.visibilityState !== "visible") return;
      if (pendingRef.current) return;
      startTransition(() => {
        router.refresh();
        setLastUpdated(Date.now());
      });
    };

    const timer = setInterval(tick, intervalMs);
    const onVisibility = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [intervalMs, router]);

  const seconds = Math.round(intervalMs / 1000);
  const updated = lastUpdated
    ? new Date(lastUpdated).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
    : null;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] font-semibold text-ink-3 ${className}`}
      title={`Live updates every ${seconds}s. Pauses while the tab is hidden.`}
    >
      <span className={`size-1.5 shrink-0 rounded-full ${pending ? "animate-pulse bg-sun-500" : "bg-mint-500"}`} aria-hidden="true" />
      <span>Live</span>
      <span className="hidden text-ink-3/80 sm:inline">
        {pending ? "updating…" : updated ? `updated ${updated}` : `every ${seconds}s`}
      </span>
      <button
        type="button"
        onClick={refreshNow}
        disabled={pending}
        aria-label="Fetch the latest data now"
        className="grid size-5 place-items-center rounded-full hover:bg-paper disabled:opacity-40"
      >
        <RefreshCw size={12} className={pending ? "animate-spin" : ""} aria-hidden="true" />
      </button>
    </span>
  );
}
