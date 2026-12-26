"use client";

import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { saveOrganizationUnits } from "@/features/workspace/server/actions";
import type { OrganizationDTO } from "../../domain/organizations";

/**
 * Master data editor for the `organizations` group hierarchy (escalation /
 * reporting groups). Independent of the departments plan on `/staffing`.
 */
export default function OrganizationUnitsPanel({ units: initial }: { units: OrganizationDTO[] }) {
  const router = useRouter();
  const [units, setUnits] = useState(initial);
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const dirty = JSON.stringify(units) !== JSON.stringify(initial);

  function addUnit() {
    const name = newName.trim();
    if (name.length < 2 || units.some((unit) => unit.name.toLowerCase() === name.toLowerCase())) return;
    // Negative ids mark unsaved rows; the server assigns real ids on save.
    const id = -Math.max(Date.now(), units.reduce((min, unit) => Math.min(min, unit.id), 0) + 1);
    setUnits((current) => [...current, { id, name, parentId: null }]);
    setNewName("");
    setMessage("");
  }

  function wouldLoop(id: number, parentId: number | null): boolean {
    let cursor = parentId;
    while (cursor !== null) {
      if (cursor === id) return true;
      cursor = units.find((unit) => unit.id === cursor)?.parentId ?? null;
    }
    return false;
  }

  async function save() {
    if (busy || !dirty) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await saveOrganizationUnits(units);
      if (!result.ok) setMessage(result.error);
      else {
        setMessage("Organization hierarchy saved.");
        router.refresh();
      }
    } catch {
      setMessage("The organization hierarchy could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card p-5" aria-labelledby="organization-units-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="organization-units-title" className="font-display text-lg font-bold">
            Hierarchy groups
          </h2>
          <p className="mt-1 text-[13px] leading-relaxed text-ink-2">
            The organization master behind escalation and reporting groups. Group a unit under a parent to build the
            hierarchy — this is separate from the department staffing plan on /staffing.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary shrink-0"
          onClick={() => void save()}
          disabled={!dirty || busy}
        >
          {busy ? "Saving…" : "Save hierarchy"}
        </button>
      </div>
      <div className="mt-4 space-y-2">
        {units.map((unit) => {
          const children = units.filter((entry) => entry.parentId === unit.id);
          const parentOptions = units.filter((entry) => entry.id !== unit.id && !wouldLoop(unit.id, entry.id));
          return (
            <div
              key={unit.id}
              className="grid gap-2 rounded-xl border border-line p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end"
            >
              <label className="text-[11px] font-semibold text-ink-3">
                Group name
                <input
                  className="field mt-1 py-2"
                  maxLength={60}
                  value={unit.name}
                  onChange={(event) =>
                    setUnits((current) =>
                      current.map((item) => (item.id === unit.id ? { ...item, name: event.target.value } : item)),
                    )
                  }
                />
              </label>
              <label className="text-[11px] font-semibold text-ink-3">
                Parent group
                <select
                  className="field mt-1 py-2"
                  value={unit.parentId ?? ""}
                  onChange={(event) => {
                    const parentId = event.target.value === "" ? null : Number(event.target.value);
                    if (wouldLoop(unit.id, parentId)) return;
                    setUnits((current) =>
                      current.map((item) => (item.id === unit.id ? { ...item, parentId } : item)),
                    );
                  }}
                >
                  <option value="">— top level —</option>
                  {parentOptions.map((entry) => (
                    <option key={entry.id} value={entry.id}>{entry.name}</option>
                  ))}
                </select>
              </label>
              <div className="flex items-center justify-between gap-2 sm:pb-2">
                <span className="text-[11px] text-ink-3">{children.length} direct report{children.length === 1 ? "" : "s"}</span>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost text-clay-800"
                  disabled={children.length > 0}
                  title={children.length > 0 ? "Remove or re-parent this group's children first." : "Remove group"}
                  aria-label={`Remove ${unit.name}`}
                  onClick={() => setUnits((current) => current.filter((item) => item.id !== unit.id))}
                >
                  <Trash2 size={15} aria-hidden="true" />
                </button>
              </div>
            </div>
          );
        })}
        {units.length === 0 && (
          <p className="rounded-xl border border-dashed border-line px-3 py-4 text-[13px] text-ink-3">
            No groups yet — add the top-level group of your organization.
          </p>
        )}
      </div>
      <form
        className="mt-3 flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          addUnit();
        }}
      >
        <label htmlFor="new-organization-unit" className="sr-only">
          New group name
        </label>
        <input
          id="new-organization-unit"
          className="field min-w-[180px] flex-1"
          maxLength={60}
          value={newName}
          onChange={(event) => setNewName(event.target.value)}
          placeholder="Add a group"
        />
        <button
          type="submit"
          className="btn btn-outline"
          disabled={newName.trim().length < 2 || units.length >= 50}
        >
          <Plus size={15} aria-hidden="true" />
          Add group
        </button>
      </form>
      <p role="status" className="mt-3 text-[12px] text-ink-2">
        {message || (dirty ? "Unsaved hierarchy changes" : "Hierarchy is up to date")}
      </p>
    </section>
  );
}
