"use client";
import { ChevronRight, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Chip, PageHeader } from "@/components/ui"; import { BotAvatar } from "@/features/agents/ui/BotAvatar";
import type { EmployeeAccountAdminRow } from "@/features/employee";
import type { DressCodeDTO } from "@/features/workspace"; import type { Provider } from "@/shared/model"; import type { Tier } from "../domain/profile";
import { PROVIDERS, PROVIDER_LABEL } from "@/shared/model";
import { RANK_META, RANK_ORDER, rankLabel } from "@/shared/rank";
import type { AgentConsoleWorkspaceProps } from "@/features/agents/ui/agent-console-props";
import { AgentEditor } from "./AgentEditor";
import { MasterPromptCard } from "./MasterPromptCard";
import { ModelCatalogue } from "./ModelCatalogue";
import { NewAgentForm } from "./NewAgentForm";
import { ProjectPolicyCard } from "./ProjectPolicyCard";
import { UserAgentCard } from "./UserAgentCard";
import { keySlotLabel } from "./agent-console-vocab";


const GROUPS: { label: string; tiers: Tier[] }[] = [
  { label: "C-level", tiers: ["c_level"] },
  { label: "Management", tiers: ["management"] },
  { label: "Employees", tiers: ["employee"] },
  { label: "Front of house", tiers: ["concierge", "security"] },
];

export default function AgentsConsole({
  workspace,
  masterPrompt,
  dressCodeDays,
  directives,
  demoMode,
  today,
  initialAgentId,
  employeeAccounts = [],
  canManageEmployees = false,
}: {
  workspace: AgentConsoleWorkspaceProps;
  masterPrompt: string;
  dressCodeDays?: DressCodeDTO[];
  /** The CEO's standing directive per bot, from assistant settings. */
  directives: Record<number, string>;
  demoMode: boolean;
  today?: string;
  initialAgentId?: number;
  /** Employee accounts bound to bots, for the per-bot access card. */
  employeeAccounts?: EmployeeAccountAdminRow[];
  /** True only for the linked owner-CEO; otherwise the card is read-only. */
  canManageEmployees?: boolean;
}) {
  const { agents, departments, models, skills, connections, requestOptions } = workspace;
  const router = useRouter();
  const hasInitial = initialAgentId !== undefined && agents.some((a) => a.id === initialAgentId);
  const [selectedId, setSelectedId] = useState<number | null>(hasInitial ? (initialAgentId as number) : (agents[0]?.id ?? null));
  const [mobileEditing, setMobileEditing] = useState(hasInitial);
  const [creatingAgent, setCreatingAgent] = useState(false);
  const selected = agents.find((a) => a.id === selectedId) ?? agents[0] ?? null;
  const modelById = useMemo(() => new Map(models.map((m) => [m.id, m])), [models]);
  const accountByBot = useMemo(() => new Map(employeeAccounts.map((row) => [row.bot.id, row])), [employeeAccounts]);

  return (
    <div className="mx-auto w-full max-w-[1240px] px-4 py-8 sm:px-8 lg:py-12">
      <div className={mobileEditing ? "hidden lg:block" : ""}>
        <PageHeader eyebrow="CEO console" title="Agents, models and skills">
          Configure the team, assign models and skills, and set the shared assistant instructions. The owner-CEO is resolved from current workspace records; the shared staff login does not identify an individual person.
        </PageHeader>
      </div>

      <div className="mt-0 grid gap-6 lg:mt-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,460px)]">
        <div className={`space-y-6 ${mobileEditing ? "hidden lg:block" : "mt-8 lg:mt-0"}`}>
          <section className="card p-5" aria-labelledby="floorplan-link">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 id="floorplan-link" className="font-display text-lg font-bold">3D office floor plan &amp; seating</h2>
                <p className="mt-1 max-w-xl text-[13px] leading-relaxed text-ink-2">
                  Rooms, doorways, windows, glass walls, furniture and workstation seating assignments live on the floor plan page, with a live 3D
                  preview of the office as you edit.
                </p>
              </div>
              <Link href="/floorplan" className="btn btn-outline shrink-0">
                Open floor plan
              </Link>
            </div>
          </section>
          <section className="card p-5" aria-labelledby="staffing-link">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 id="staffing-link" className="font-display text-lg font-bold">Staffing &amp; dress code</h2>
                <p className="mt-1 max-w-xl text-[13px] leading-relaxed text-ink-2">
                  Target headcount, department staffing plans and company-wide dress code schedules live on the staffing page.
                </p>
              </div>
              <Link href="/staffing" className="btn btn-outline shrink-0">
                Open staffing planner
              </Link>
            </div>
          </section>
          <section className="card p-5" aria-labelledby="hierarchy-link">
            <h2 id="hierarchy-link" className="font-display text-lg font-bold">Company hierarchy</h2>
            <p className="mt-1 text-[13px] leading-relaxed text-ink-2">
              Every bot sits on one ladder: CEO, CFO, CTO, COO, Director, Vice President, General Manager, Manager, Officer, Staff.
              Set a bot&apos;s level in the editor, then see the reporting tree. Meetings use the signed-in workspace operator, re-checked against the current owner-CEO record.
            </p>
            <ul className="mt-3 flex flex-wrap gap-1.5">
              {RANK_ORDER.map((key) => (
                <li key={key} className="rounded-full border border-line px-2.5 py-1 font-mono text-[11px] text-ink-2">
                  {RANK_META[key].level} · {rankLabel(key)}
                </li>
              ))}
            </ul>
            <Link href="/organization" className="btn btn-outline mt-4">
              Open the org chart
            </Link>
          </section>
          <ProjectPolicyCard initial={workspace.projectPolicy} />
          <section className="card p-5" aria-labelledby="account-lifecycle-link">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 id="account-lifecycle-link" className="font-display text-lg font-bold">Enterprise lifecycle</h2>
                <p className="mt-1 max-w-xl text-[13px] leading-relaxed text-ink-2">
                  Clean-start resets and enterprise lifecycle transitions live in workspace account settings.
                </p>
              </div>
              <Link href="/account" className="btn btn-outline shrink-0">
                Open account settings
              </Link>
            </div>
          </section>
          <MasterPromptCard initialPrompt={masterPrompt} />
          <section className="card p-5" aria-labelledby="connections">
            <h2 id="connections" className="font-display text-lg font-bold">
              Provider connections
            </h2>
            <p className="mt-1 text-[13px] leading-relaxed text-ink-2">
              API keys live in server environment variables and are never sent to the browser. A bot whose provider has
              no key answers through the clearly labelled local assistant.
            </p>
            <ul className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {PROVIDERS.map((p) => {
                const slots = requestOptions.keySlots[p] ?? [];
                const setCount = slots.filter(Boolean).length;
                return (
                  <li key={p} className="rounded-xl border border-line p-3">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold">{PROVIDER_LABEL[p]}</p>
                      {connections[p] ? (
                        <Chip tone="mint" dot>
                          Connected
                        </Chip>
                      ) : (
                        <Chip tone="sun" dot>
                          No key set
                        </Chip>
                      )}
                    </div>
                    <ul className="mt-2 space-y-1">
                      {slots.map((isSet, index) => (
                        <li key={index} className="flex items-center justify-between gap-2">
                          <span className="text-[11px] text-ink-3">{keySlotLabel(index)}</span>
                          <span
                            className={`size-1.5 shrink-0 rounded-full ${isSet ? "bg-mint-500" : "bg-line-2"}`}
                            role="img"
                            aria-label={isSet ? "Key set" : "Not set"}
                            title={isSet ? "Key set on the server" : "Not set"}
                          />
                        </li>
                      ))}
                    </ul>
                    <p className="mt-2 text-[11px] leading-relaxed text-ink-3">
                      {setCount === 0
                        ? connections[p]
                          ? "Connected via fallback server key. Set slot 1 for a dedicated key."
                          : "Set the first slot to connect this provider."
                        : `${setCount} of ${slots.length} numeric slots in use. Assign a slot per model in the catalogue.`}
                    </p>
                  </li>
                );
              })}
            </ul>
            <p className="mt-3 text-[12px] leading-relaxed text-ink-3">
              Add an alternate key by setting the provider&apos;s next numbered slot in the server environment. Key values and
              environment-variable names are never shown here.
            </p>
          </section>

          <section className="card p-2 sm:p-3" aria-labelledby="roster-title">
            <div className="flex items-center justify-between gap-3 px-3 pt-3">
              <h2 id="roster-title" className="font-display text-lg font-bold">Bots roster</h2>
              <button type="button" className="btn btn-sm btn-outline" onClick={() => setCreatingAgent((value) => !value)}><Plus size={15} aria-hidden="true" />Add bot</button>
            </div>
            {creatingAgent && <NewAgentForm departments={departments} onCreated={(id) => {
              setCreatingAgent(false);
              setSelectedId(id);
              setMobileEditing(true);
              router.refresh();
            }} onCancel={() => setCreatingAgent(false)} />}
            {agents.length === 0 ? (
              <p className="p-3 text-sm text-ink-2">No bots have been created yet.</p>
            ) : (
              GROUPS.map((g) => {
                const list = agents.filter((a) => g.tiers.includes(a.tier));
                if (!list.length) return null;
                return (
                  <div key={g.label} className="mt-3">
                    <h3 className="eyebrow px-3">{g.label}</h3>
                    <ul className="mt-1">
                      {list.map((a) => {
                        const model = a.modelId ? modelById.get(a.modelId) : undefined;
                        const active = a.id === selectedId;
                        return (
                          <li key={a.id}>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedId(a.id);
                                setMobileEditing(true);
                                window.scrollTo({ top: 0 });
                              }}
                              aria-current={active ? "true" : undefined}
                              className={`flex min-h-[60px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors ${
                                active ? "lg:bg-mint-50 lg:ring-1 lg:ring-mint-300" : ""
                              } hover:bg-paper`}
                            >
                              <BotAvatar agent={a} size={38} />
                              <span className="min-w-0 flex-1">
                                <span className="flex items-center gap-1.5 text-[15px] font-semibold">
                                  <span className="truncate">{a.name}</span>
                                  {a.isOwner && <span className="rounded bg-[#f3e7c4] px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-[#6b5210]">YOU</span>}
                                </span>
                                <span className="block truncate text-[13px] text-ink-2">
                                  <span className="font-mono text-[11px] text-ink-3">{rankLabel(a.rank)}</span> · {a.title}
                                </span>
                              </span>
                              <span className="hidden shrink-0 text-right sm:block">
                                <span className="block font-mono text-[12px] text-ink">{model?.label ?? "No model"}</span>
                                <span className="block text-[12px] text-ink-3">
                                  {a.skillIds.length} {a.skillIds.length === 1 ? "skill" : "skills"}
                                </span>
                              </span>
                              <ChevronRight size={17} className="shrink-0 text-ink-3" aria-hidden="true" />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })
            )}
          </section>

          <ModelCatalogue models={models} agents={agents} connections={connections} keySlots={requestOptions.keySlots} defaultUserAgent={requestOptions.defaultUserAgent} />
          <UserAgentCard initialValue={requestOptions.defaultUserAgent} />
        </div>

        <div className={mobileEditing ? "" : "hidden lg:block"}>
          {selected ? (
            <div className="lg:sticky lg:top-6">
              <AgentEditor
                key={selected.id}
                agent={selected}
                dressStyle={workspace.dressCode?.style}
                directive={directives[selected.id] ?? ""}
                models={models}
                skills={skills}
                departments={departments}
                connections={connections}
                employeeAccount={accountByBot.get(selected.id) ?? null}
                canManageEmployees={canManageEmployees}
                demoMode={demoMode}
                onDeleted={() => { setSelectedId(null); setMobileEditing(false); router.refresh(); }}
                onBack={() => setMobileEditing(false)}
              />
            </div>
          ) : (
            <div className="card p-6 text-sm text-ink-2">Choose a bot from the roster to configure it.</div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------- editor ---------- */
