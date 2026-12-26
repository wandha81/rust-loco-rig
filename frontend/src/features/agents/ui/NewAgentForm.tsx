"use client";

import { useState, type FormEvent } from "react";
import { Check } from "lucide-react";
import { GENDERS } from "@/shared/avatar";
import { createAgent } from "@/features/agents/server/actions";
import type { DepartmentDTO } from "@/features/workspace";

export function NewAgentForm({ departments, onCreated, onCancel }: { departments: DepartmentDTO[]; onCreated: (id: number) => void; onCancel: () => void }) {
  const [name, setName] = useState("");
  const [title, setTitle] = useState("");
  const [department, setDepartment] = useState(departments[0]?.name ?? "");
  const [tier, setTier] = useState<"employee" | "management" | "c_level">("employee");
  const [gender, setGender] = useState<string>("automatic");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function create(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await createAgent({
        name,
        title,
        department,
        tier,
        gender: gender === "automatic" ? undefined : gender,
      });
      if (!result.ok) setMessage(result.error);
      else onCreated(result.data.id);
    } catch {
      setMessage("The bot could not be created. Check your connection and try again.");
    } finally { setBusy(false); }
  }
  return <form onSubmit={create} className="mx-3 mt-3 grid gap-3 rounded-2xl border border-mint-300 bg-mint-50/40 p-4 sm:grid-cols-2">
    <label className="text-[12px] font-semibold text-ink-2">Bot name<input autoFocus className="field mt-1" maxLength={60} value={name} onChange={(event) => setName(event.target.value)} required minLength={2} /></label>
    <label className="text-[12px] font-semibold text-ink-2">Role title<input className="field mt-1" maxLength={80} value={title} onChange={(event) => setTitle(event.target.value)} required minLength={2} /></label>
    <label className="text-[12px] font-semibold text-ink-2">Department<select className="field mt-1" value={department} onChange={(event) => setDepartment(event.target.value)} required>{departments.map((org) => <option key={org.id} value={org.name}>{org.name}</option>)}</select></label>
    <label className="text-[12px] font-semibold text-ink-2">Staff tier<select className="field mt-1" value={tier} onChange={(event) => setTier(event.target.value as typeof tier)}><option value="employee">Employee</option><option value="management">Management</option><option value="c_level">C-level</option></select></label>
    <label className="text-[12px] font-semibold text-ink-2 sm:col-span-2">Appearance gender<select className="field mt-1" value={gender} onChange={(event) => setGender(event.target.value)}><option value="automatic">Automatic</option>{Object.entries(GENDERS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
    <div className="flex items-center justify-between gap-2 sm:col-span-2"><p role="status" className="text-[12px] text-clay-800">{message}</p><div className="flex gap-2"><button type="button" className="btn btn-sm btn-ghost" onClick={onCancel}>Cancel</button><button type="submit" className="btn btn-sm btn-primary" disabled={busy || departments.length === 0}>{busy ? "Creating…" : "Create bot"}</button></div></div>
  </form>;
}

/* ---------- shared assistant instructions ---------- */
