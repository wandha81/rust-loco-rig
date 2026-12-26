"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { updateMasterPrompt } from "@/features/agents/server/actions";

export function MasterPromptCard({ initialPrompt }: { initialPrompt: string }) {
  const router = useRouter();
  const [prompt, setPrompt] = useState(initialPrompt);
  const [savedPrompt, setSavedPrompt] = useState(initialPrompt);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || prompt.trim() === savedPrompt) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await updateMasterPrompt(prompt);
      if (!result.ok) {
        setMessage(result.error);
      } else {
        setSavedPrompt(prompt.trim());
        setMessage("Master prompt saved.");
        router.refresh();
      }
    } catch {
      setMessage("The master prompt could not be saved. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card p-5" aria-labelledby="master-prompt-title">
      <h2 id="master-prompt-title" className="font-display text-lg font-bold">Master prompt &amp; context memory</h2>
      <p className="mt-1 text-[13px] leading-relaxed text-ink-2">
        Shared instructions apply to every bot. Chat automatically keeps a short rolling memory and sends only recent turns plus workspace records relevant to the latest question, reducing repeated prompt tokens.
      </p>
      <form onSubmit={submit} className="mt-4">
        <label htmlFor="master-prompt" className="label">Global instructions</label>
        <textarea
          id="master-prompt"
          className="field min-h-28 leading-relaxed"
          maxLength={1600}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
        />
        <div className="mt-2 flex items-center justify-between gap-3">
          <p className="text-[12px] text-ink-3">{prompt.length}/1600 characters · used by all connected chat models</p>
          <button type="submit" className="btn btn-primary shrink-0" disabled={busy || prompt.trim() === savedPrompt}>
            {busy ? "Saving…" : "Save prompt"}
          </button>
        </div>
        {message && <p role="status" className="mt-2 text-[13px] text-ink-2">{message}</p>}
      </form>
    </section>
  );
}

/* ---------- model catalogue ---------- */
