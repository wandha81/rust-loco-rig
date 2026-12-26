"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * Runs the daily stand-up for one project through `/api/scrum` and refreshes the
 * server-rendered data. Shared by the dashboard project card and the project detail page.
 */
export function useStandup(): {
  runStandup: (projectId: number) => Promise<void>;
  standupBusy: number | null;
  standupError: { id: number; message: string } | null;
} {
  const router = useRouter();
  const [standupBusy, setStandupBusy] = useState<number | null>(null);
  const [standupError, setStandupError] = useState<{ id: number; message: string } | null>(null);

  async function runStandup(projectId: number) {
    setStandupBusy(projectId);
    setStandupError(null);
    try {
      const res = await fetch("/api/scrum", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ projectId }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || "The stand-up notes could not be saved.");
      router.refresh();
    } catch (err) {
      setStandupError({
        id: projectId,
        message:
          err instanceof Error && !(err instanceof TypeError)
            ? err.message
            : "The stand-up could not be run. Check your connection and try again.",
      });
    } finally {
      setStandupBusy(null);
    }
  }

  return { runStandup, standupBusy, standupError };
}
