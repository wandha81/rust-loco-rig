"use client";

import { useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import { Check, Trash2, UserPlus } from "lucide-react";
import { assignProjectMember, removeProjectMember } from "@/features/projects/server/actions";
import { BotAvatar } from "@/features/agents/ui/BotAvatar";
import { canAssignStaff, projectLoadByAgent, staffableAgents, type ActingRole } from "@/features/projects";
import { type AgentRosterDTO } from "@/features/agents";
import { type ProjectDTO } from "../domain/project-dto";
import { byId } from "./project-lifecycle-helpers";

/**
 The project staffing section: member assignment and load.
 */
export function StaffSection({
  project,
  projects,
  agents,
  role,
  maxProjectsPerStaff,
}: {
  project: ProjectDTO;
  projects: ProjectDTO[];
  agents: AgentRosterDTO[];
  role: ActingRole;
  maxProjectsPerStaff: number;
}) {
  const router = useRouter();
  const [pick, setPick] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const canStaff = canAssignStaff(role).ok;
  const load = useMemo(() => projectLoadByAgent(projects), [projects]);
  const candidates = useMemo(
    () => staffableAgents(agents).filter((agent) => !project.memberIds.includes(agent.id) && agent.id !== project.leadId),
    [agents, project.memberIds, project.leadId],
  );

  async function assign(agentId: number) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await assignProjectMember(project.id, agentId);
      if (!res.ok) setMessage({ tone: "error", text: res.error });
      else {
        setMessage({ tone: "ok", text: "Staff assigned." });
        setPick("");
        router.refresh();
      }
    } catch {
      setMessage({ tone: "error", text: "The assignment could not be saved. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  async function unassign(agentId: number) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await removeProjectMember(project.id, agentId);
      if (!res.ok) setMessage({ tone: "error", text: res.error });
      else router.refresh();
    } catch {
      setMessage({ tone: "error", text: "The change could not be saved. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <h3 className="eyebrow mb-2">Staff &amp; workload</h3>
      <p className="mb-3 text-[13px] leading-relaxed text-ink-2">
        {canStaff
          ? `Assign the staff the project needs. A bot can carry at most ${maxProjectsPerStaff} projects; the CEO sets that limit in the console.`
          : `Only IT Management assigns staff. A bot can carry at most ${maxProjectsPerStaff} projects.`}
      </p>
      <ul className="space-y-2">
        {project.leadId !== null && byId(agents, project.leadId) && (
          <li className="flex items-center gap-3 rounded-xl border border-line bg-paper px-3 py-2">
            <BotAvatar agent={byId(agents, project.leadId)!} size={26} />
            <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">
              {byId(agents, project.leadId)!.name} <span className="font-normal text-ink-3">· lead</span>
            </span>
            <span className="font-mono text-[12px] text-ink-2">
              {load.get(project.leadId) ?? 0}/{maxProjectsPerStaff} projects
            </span>
          </li>
        )}
        {project.memberIds.map((id) => {
          const agent = byId(agents, id);
          if (!agent) return null;
          return (
            <li key={id} className="flex items-center gap-3 rounded-xl border border-line bg-paper px-3 py-2">
              <BotAvatar agent={agent} size={26} />
              <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">
                {agent.name} <span className="font-normal text-ink-3">· {agent.title}</span>
              </span>
              <span className="font-mono text-[12px] text-ink-2">
                {load.get(id) ?? 0}/{maxProjectsPerStaff} projects
              </span>
              {canStaff && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  aria-label={`Remove ${agent.name} from ${project.name}`}
                  disabled={busy}
                  onClick={() => void unassign(id)}
                >
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              )}
            </li>
          );
        })}
        {project.memberIds.length === 0 && project.leadId === null && (
          <li className="rounded-xl border border-dashed border-line-2 px-3 py-2 text-[13px] text-ink-2">Nobody is staffed on this project yet.</li>
        )}
      </ul>

      {canStaff && (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="min-w-48 flex-1">
            <span className="mb-1 block text-[12px] font-medium text-ink-2">Add a bot</span>
            <select className="field" value={pick} disabled={busy} onChange={(event) => setPick(event.target.value)}>
              <option value="">Choose someone…</option>
              {candidates.map((agent) => {
                const used = load.get(agent.id) ?? 0;
                return (
                  <option key={agent.id} value={String(agent.id)} disabled={used >= maxProjectsPerStaff}>
                    {agent.name} · {agent.title} ({used}/{maxProjectsPerStaff})
                  </option>
                );
              })}
            </select>
          </label>
          <button type="button" className="btn btn-primary" disabled={busy || !pick} onClick={() => void assign(Number(pick))}>
            <UserPlus size={16} aria-hidden="true" />
            Assign
          </button>
        </div>
      )}
      {message && (
        <p role={message.tone === "error" ? "alert" : "status"} className={`mt-2 text-[12px] font-medium ${message.tone === "error" ? "text-clay-800" : "text-mint-800"}`}>
          {message.text}
        </p>
      )}
    </div>
  );
}
