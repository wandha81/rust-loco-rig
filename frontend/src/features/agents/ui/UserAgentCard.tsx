"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { saveRequestOptions } from "@/features/agents/server/actions";
import type { RequestOptionsDTO } from "../domain/defaults";
import { DEFAULT_USER_AGENT } from "./agent-console-vocab";

export function UserAgentCard({ initialValue }: { initialValue: string }) {
  const router = useRouter();
  const [value, setValue] = useState(initialValue);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const res = await saveRequestOptions({ defaultUserAgent: value });
      if (res.ok) {
        setStatus(value.trim() ? `Every provider call now identifies as ${value.trim()}.` : `Back to the default ${DEFAULT_USER_AGENT}.`);
        router.refresh();
      } else {
        setError(res.fields?.defaultUserAgent ?? res.error);
      }
    } catch {
      setError("The User-Agent could not be saved. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card p-5" aria-labelledby="user-agent">
      <h2 id="user-agent" className="font-display text-lg font-bold">
        User-Agent
      </h2>
      <p className="mt-1 text-[13px] leading-relaxed text-ink-2">
        The default <span className="font-mono text-[12px]">user-agent</span> every provider request sends. A model can
        override it in the catalogue above.
      </p>
      <form onSubmit={save} noValidate className="mt-3">
        <label htmlFor="default-ua" className="label">
          Default User-Agent
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <input
            id="default-ua"
            className="field flex-1 font-mono text-[12px]"
            maxLength={180}
            placeholder={DEFAULT_USER_AGENT}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            aria-invalid={Boolean(error)}
          />
          <button type="submit" className="btn btn-outline shrink-0" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
        <p className="mt-1.5 text-[12px] text-ink-3">
          Leave blank to use <span className="font-mono">{DEFAULT_USER_AGENT}</span>. Line breaks are not allowed.
        </p>
        {error && (
          <p role="alert" className="error-text">
            {error}
          </p>
        )}
        {status && (
          <p role="status" className="mt-2 text-[13px] font-medium text-mint-800">
            {status}
          </p>
        )}
      </form>
    </section>
  );
}

/**
 * CEO setting for the project board: how many projects one bot may carry and how the
 * priority levels are reserved. The dashboard enforces the limit on every assignment.
 */
