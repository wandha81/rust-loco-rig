"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { saveProjectPolicy } from "@/features/projects/server/actions";
import { MAX_PROJECTS_PER_STAFF, MIN_PROJECTS_PER_STAFF, type ProjectPolicyDTO } from "@/features/projects";

export function ProjectPolicyCard({ initial }: { initial: ProjectPolicyDTO }) {
  const router = useRouter();
  const [value, setValue] = useState(String(initial.maxProjectsPerStaff));
  const [saved, setSaved] = useState(initial.maxProjectsPerStaff);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const parsed = Number(value);
  const dirty = parsed !== saved;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !dirty) return;
    setBusy(true);
    setStatus(null);
    try {
      const result = await saveProjectPolicy({ maxProjectsPerStaff: parsed });
      if (!result.ok) {
        setStatus({ tone: "error", text: result.error });
      } else {
        setSaved(parsed);
        setStatus({ tone: "ok", text: `Each bot may now carry ${parsed} projects at once.` });
        router.refresh();
      }
    } catch {
      setStatus({ tone: "error", text: "The project policy could not be saved. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card p-5" aria-labelledby="project-policy">
      <h2 id="project-policy" className="font-display text-lg font-bold">
        Project policy
      </h2>
      <p className="mt-1 text-[13px] leading-relaxed text-ink-2">
        Projects carry the full seven-phase SDLC lifecycle and every review, report and status request is stored. A manager
        may not staff a bot on more projects than the limit below.
      </p>
      <form onSubmit={submit} noValidate className="mt-3 flex flex-wrap items-end gap-3">
        <label htmlFor="max-projects" className="min-w-32">
          <span className="mb-1 block text-[12px] font-medium text-ink-2">Projects per bot</span>
          <input
            id="max-projects"
            type="number"
            min={MIN_PROJECTS_PER_STAFF}
            max={MAX_PROJECTS_PER_STAFF}
            step={1}
            className="field w-24 tabular-nums"
            value={value}
            disabled={busy}
            onChange={(event) => setValue(event.target.value)}
          />
        </label>
        <button type="submit" className="btn btn-primary" disabled={busy || !dirty}>
          {busy ? "Saving…" : "Save limit"}
        </button>
        <span className="text-[12px] text-ink-3">
          Between {MIN_PROJECTS_PER_STAFF} and {MAX_PROJECTS_PER_STAFF}; the default is 5.
        </span>
      </form>
      <ul className="mt-3 space-y-1 text-[12px] leading-relaxed text-ink-2">
        <li>CTO: opens and removes any project, including priority level 1 and 2, and asks management for status updates.</li>
        <li>Manager, GM and VP: opens or removes priority level 3–5 or a bug fix / patch, staffs the team and moves the SDLC status.</li>
      </ul>
      {status && (
        <p role={status.tone === "error" ? "alert" : "status"} className={`mt-2 text-[13px] font-medium ${status.tone === "error" ? "text-clay-800" : "text-mint-800"}`}>
          {status.text}
        </p>
      )}
    </section>
  );
}
