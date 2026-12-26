"use client";

import { BadgeCheck, Check, MessageCircle } from "lucide-react"; import Link from "next/link"; import { useState, type FormEvent } from "react";
import { checkInVisitor } from "@/features/workspace/server/actions"; import { LocalTime } from "@/components/ui"; import { BotAvatar } from "@/features/agents/ui/BotAvatar";
import { TIER_LABEL } from "@/features/agents/ui/tier-label"; import { VISIT_PURPOSES, type VisitorDTO } from "@/features/workspace"; import type { AgentRosterDTO } from "@/features/agents";
import { Bubble, PanelHeader } from "./panel-shared";

/* ---------- security guard: visitor check-in ---------- */

export function GuardPanel({
  guard,
  concierge,
  hosts,
  minute,
  onBack,
  onCheckedIn,
  onAskConcierge,
}: {
  guard: AgentRosterDTO;
  concierge: AgentRosterDTO | null;
  hosts: AgentRosterDTO[];
  minute: number | null;
  onBack: () => void;
  onCheckedIn: (visitor: VisitorDTO) => void;
  onAskConcierge: () => void;
}) {
  const [form, setForm] = useState({ fullName: "", company: "", purpose: "", hostId: "", gender: "neutral", accessHours: "24" });
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [visitor, setVisitor] = useState<VisitorDTO | null>(null);

  const greeting = minute === null ? "Hello" : minute < 720 ? "Good morning" : minute < 1020 ? "Good afternoon" : "Good evening";
  const host = visitor ? hosts.find((h) => h.id === visitor.hostId) : null;
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    setFields((f) => ({ ...f, [key]: "" }));
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    const next: Record<string, string> = {};
    if (form.fullName.trim().length < 2) next.fullName = "Tell the guard your full name.";
    if (!form.purpose) next.purpose = "Choose the reason for your visit.";
    if (!form.hostId) next.hostId = "Choose who you are here to see.";
    if (!(["feminine", "masculine", "neutral"] as string[]).includes(form.gender)) next.gender = "Choose a gender for the guide's greeting.";
    if (!Number.isInteger(Number(form.accessHours)) || Number(form.accessHours) < 1 || Number(form.accessHours) > 168) next.accessHours = "Choose 1 to 168 hours.";
    setFields(next);
    if (Object.keys(next).length) return;

    setPending(true);
    setError(null);
    try {
      const res = await checkInVisitor({
        fullName: form.fullName,
        company: form.company,
        purpose: form.purpose,
        gender: form.gender,
        accessHours: form.accessHours,
        hostId: Number(form.hostId),
      });
      if (res.ok) {
        setVisitor(res.data);
        onCheckedIn(res.data);
      } else {
        setError(res.error);
        setFields(res.fields ?? {});
      }
    } catch {
      setError("The check-in could not be sent. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  const tiers: AgentRosterDTO["tier"][] = ["c_level", "management", "employee"];

  return (
    <div className="flex flex-col">
      <PanelHeader onBack={onBack}>
        <div className="flex items-center gap-3">
          <BotAvatar agent={guard} size={40} />
          <div className="min-w-0">
            <h2 className="truncate font-display text-lg leading-tight font-bold">{guard.name}</h2>
            <p className="truncate text-[13px] text-ink-2">{guard.title} · Front door</p>
          </div>
        </div>
      </PanelHeader>

      <div className="space-y-4 p-5">
        {visitor ? (
          <>
            <Bubble>
              You&apos;re cleared, {visitor.fullName.split(" ")[0]}. {host ? `${host.name} knows you're here. ` : ""}
              Keep your badge visible{concierge ? `, and ${concierge.name} at the front desk can answer anything else.` : "."}
            </Bubble>

            <div className="rise overflow-hidden rounded-2xl border border-ink bg-ink text-on-ink shadow-float">
              <div className="flex items-center justify-between bg-mint-400 px-4 py-2.5 text-on-accent">
                <span className="font-mono text-[11px] font-semibold tracking-[0.16em] uppercase">Visitor badge</span>
                <BadgeCheck size={18} aria-hidden="true" />
              </div>
              <div className="px-4 py-4">
                <p className="font-display text-2xl leading-tight font-bold break-words">{visitor.fullName}</p>
                {visitor.company && <p className="mt-0.5 text-sm text-on-ink/75">{visitor.company}</p>}
                <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                  <div>
                    <dt className="text-[11px] tracking-wide text-on-ink/75 uppercase">Visiting</dt>
                    <dd className="font-semibold">{host?.name ?? "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] tracking-wide text-on-ink/75 uppercase">Reason</dt>
                    <dd className="font-semibold">{visitor.purpose}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] tracking-wide text-on-ink/75 uppercase">Badge</dt>
                    <dd className="font-mono text-base font-semibold text-on-ink">{visitor.badgeCode}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] tracking-wide text-on-ink/75 uppercase">Checked in</dt>
                    <dd className="font-mono font-semibold">
                      <LocalTime iso={visitor.checkedInAt} />
                    </dd>
                  </div>
                </dl>
              </div>
            </div>

            <div className="flex flex-col gap-2.5">
              {concierge && (
                <button type="button" className="btn btn-primary" onClick={onAskConcierge}>
                  <MessageCircle size={17} aria-hidden="true" />
                  Ask {concierge.name} at reception
                </button>
              )}
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => {
                  setVisitor(null);
                  setForm({ fullName: "", company: "", purpose: "", hostId: "", gender: "neutral", accessHours: "24" });
                }}
              >
                Check in another visitor
              </button>
              <Link href="/visitors" className="btn btn-ghost">
                Open visitor log · retrieve tour pass
              </Link>
            </div>
          </>
        ) : (
          <>
            <Bubble>
              {greeting}, and welcome to RIMORA. I&apos;m {guard.name}. Before I open the door I need to know who you
              are, who you&apos;re here to see and why.
            </Bubble>

            <form onSubmit={submit} noValidate className="space-y-4">
              <div>
                <label htmlFor="v-name" className="label">
                  Your full name
                </label>
                <input
                  id="v-name"
                  className="field"
                  autoComplete="name"
                  maxLength={80}
                  value={form.fullName}
                  onChange={set("fullName")}
                  aria-invalid={Boolean(fields.fullName)}
                  aria-describedby={fields.fullName ? "v-name-err" : undefined}
                />
                {fields.fullName && (
                  <p id="v-name-err" className="error-text">
                    {fields.fullName}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="v-company" className="label">
                  Company <span className="font-normal text-ink-3">(optional)</span>
                </label>
                <input
                  id="v-company"
                  className="field"
                  autoComplete="organization"
                  maxLength={80}
                  value={form.company}
                  onChange={set("company")}
                />
              </div>
              <div>
                <label htmlFor="v-gender" className="label">Gender for your tour guide&apos;s greeting</label>
                <select
                  id="v-gender"
                  className="field"
                  value={form.gender}
                  onChange={set("gender")}
                  aria-invalid={Boolean(fields.gender)}
                  aria-describedby={fields.gender ? "v-gender-err" : undefined}
                >
                  <option value="neutral">Neutral — use my name without an honorific</option>
                  <option value="feminine">Feminine — Mrs.</option>
                  <option value="masculine">Masculine — Mr.</option>
                </select>
                {fields.gender && <p id="v-gender-err" className="error-text">{fields.gender}</p>}
              </div>
              <div>
                <label htmlFor="v-access-hours" className="label">Guest tour-pass validity (hours)</label>
                <input
                  id="v-access-hours"
                  className="field"
                  type="number"
                  min={1}
                  max={168}
                  step={1}
                  value={form.accessHours}
                  onChange={set("accessHours")}
                  aria-invalid={Boolean(fields.accessHours)}
                  aria-describedby={fields.accessHours ? "v-access-hours-err" : "v-access-hours-help"}
                />
                <p id="v-access-hours-help" className="mt-1 text-[12px] text-ink-3">Default 24 hours; choose 1–168 hours. The guard can hand the code over from the visitor log.</p>
                {fields.accessHours && <p id="v-access-hours-err" className="error-text">{fields.accessHours}</p>}
              </div>
              <div>
                <label htmlFor="v-purpose" className="label">
                  Reason for your visit
                </label>
                <select
                  id="v-purpose"
                  className="field"
                  value={form.purpose}
                  onChange={set("purpose")}
                  aria-invalid={Boolean(fields.purpose)}
                  aria-describedby={fields.purpose ? "v-purpose-err" : undefined}
                >
                  <option value="">Choose a reason</option>
                  {VISIT_PURPOSES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
                {fields.purpose && (
                  <p id="v-purpose-err" className="error-text">
                    {fields.purpose}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="v-host" className="label">
                  Who are you here to see?
                </label>
                <select
                  id="v-host"
                  className="field"
                  value={form.hostId}
                  onChange={set("hostId")}
                  aria-invalid={Boolean(fields.hostId)}
                  aria-describedby={fields.hostId ? "v-host-err" : undefined}
                >
                  <option value="">Choose a host</option>
                  {tiers.map((tier) => (
                    <optgroup key={tier} label={TIER_LABEL[tier]}>
                      {hosts
                        .filter((h) => h.tier === tier)
                        .map((h) => (
                          <option key={h.id} value={h.id}>
                            {h.name} — {h.title}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </select>
                {fields.hostId && (
                  <p id="v-host-err" className="error-text">
                    {fields.hostId}
                  </p>
                )}
              </div>

              {error && (
                <p role="alert" className="rounded-xl bg-clay-100 px-3.5 py-3 text-sm font-medium text-clay-800">
                  {error}
                </p>
              )}

              <button type="submit" className="btn btn-primary w-full" disabled={pending}>
                {pending ? "Checking you in…" : "Check in"}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

/* ---------- chat with a bot ---------- */
