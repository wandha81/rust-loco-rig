"use client";

import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { saveDepartments } from "@/features/workspace/server/actions";
import type { AgentRosterDTO } from "@/features/agents";
import type { DepartmentDTO } from "@/features/workspace";

export default function DepartmentPlanner({
  departments: initial,
  agents,
}: {
  departments: DepartmentDTO[];
  agents: AgentRosterDTO[];
}) {
  const router = useRouter();
  const [departments, setDepartments] = useState(initial);
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const dirty = JSON.stringify(departments) !== JSON.stringify(initial);

  function addDepartment() {
    const name = newName.trim();
    if (name.length < 2 || departments.some((dept) => dept.name.toLowerCase() === name.toLowerCase())) return;
    // Negative ids mark unsaved rows; the server assigns real ids on save.
    const id = -Math.max(Date.now(), departments.reduce((min, dept) => Math.min(min, dept.id), 0) + 1);
    setDepartments((current) => [...current, { id, name, requiredBots: 1 }]);
    setNewName("");
    setMessage("");
  }

  async function save() {
    if (busy || !dirty) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await saveDepartments(departments);
      if (!result.ok) setMessage(result.error);
      else {
        setMessage("Department structure saved.");
        router.refresh();
      }
    } catch {
      setMessage("The department structure could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card p-5" aria-labelledby="department-plan-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="department-plan-title" className="font-display text-lg font-bold">
            Departments &amp; staffing plan
          </h2>
          <p className="mt-1 text-[13px] leading-relaxed text-ink-2">
            Create or rename departments and set the target bot headcount. Current roster size is shown separately
            from the planned requirement.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary shrink-0"
          onClick={() => void save()}
          disabled={!dirty || busy}
        >
          {busy ? "Saving…" : "Save structure"}
        </button>
      </div>
      <div className="mt-4 space-y-2">
        {departments.map((dept) => {
          const actual = agents.filter((agent) => agent.department === dept.name).length;
          return (
            <div
              key={dept.id}
              className="grid gap-2 rounded-xl border border-line p-3 sm:grid-cols-[minmax(0,1fr)_130px_auto] sm:items-end"
            >
              <label className="text-[11px] font-semibold text-ink-3">
                Department
                <input
                  className="field mt-1 py-2"
                  maxLength={60}
                  value={dept.name}
                  onChange={(event) =>
                    setDepartments((current) =>
                      current.map((item) => (item.id === dept.id ? { ...item, name: event.target.value } : item)),
                    )
                  }
                />
              </label>
              <label className="text-[11px] font-semibold text-ink-3">
                Required bots
                <input
                  type="number"
                  min="0"
                  max="200"
                  step="1"
                  className="field mt-1 py-2 font-mono"
                  value={dept.requiredBots}
                  onChange={(event) =>
                    setDepartments((current) =>
                      current.map((item) =>
                        item.id === dept.id ? { ...item, requiredBots: Number(event.target.value) } : item,
                      ),
                    )
                  }
                />
              </label>
              <div className="flex items-center justify-between gap-2 sm:pb-2">
                <span className="text-[11px] text-ink-3">Current: {actual}</span>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost text-clay-800"
                  disabled={actual > 0}
                  title={actual > 0 ? "Move or remove this department's bots first." : "Remove department"}
                  aria-label={`Remove ${dept.name}`}
                  onClick={() => setDepartments((current) => current.filter((item) => item.id !== dept.id))}
                >
                  <Trash2 size={15} aria-hidden="true" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <form
        className="mt-3 flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          addDepartment();
        }}
      >
        <label htmlFor="new-department" className="sr-only">
          New department name
        </label>
        <input
          id="new-department"
          className="field min-w-[180px] flex-1"
          maxLength={60}
          value={newName}
          onChange={(event) => setNewName(event.target.value)}
          placeholder="Add a department"
        />
        <button
          type="submit"
          className="btn btn-outline"
          disabled={newName.trim().length < 2 || departments.length >= 50}
        >
          <Plus size={15} aria-hidden="true" />
          Add department
        </button>
      </form>
      <p role="status" className="mt-3 text-[12px] text-ink-2">
        {message || (dirty ? "Unsaved department changes" : "Plan is up to date")}
      </p>
    </section>
  );
}
