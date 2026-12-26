import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight, Bot, GitBranch, ShieldCheck, Workflow } from "lucide-react";
import { Chip, PageHeader, type Tone } from "@/components/ui";
import { LiveRefresh } from "@/components/ui";
import { ProjectDelegationActions } from "@/features/delegation/ui/ProjectDelegationActions";
import { ProjectLifecycleGateActions, StartProjectLifecycleButton } from "@/features/delegation/ui/ProjectLifecycleGateActions";
import { requireStaffAccess } from "@/features/identity";
import {
  listProjectDelegations,
  projectDelegationEnabled,
  type ProjectDelegationDTO,
  type ProjectDelegationStatus,
} from "@/features/delegation/infrastructure/project-delegation";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Project delegations" };

const STATUSES: ProjectDelegationStatus[] = ["queued", "running", "awaiting_approval", "approved", "rejected", "failed", "expired"];

const STATUS_META: Record<ProjectDelegationStatus, { label: string; tone: Tone; dot: boolean }> = {
  queued: { label: "Queued", tone: "neutral", dot: false },
  running: { label: "Running", tone: "plum", dot: true },
  awaiting_approval: { label: "Awaiting approval", tone: "sun", dot: true },
  approved: { label: "Approved", tone: "mint", dot: false },
  rejected: { label: "Rejected", tone: "clay", dot: false },
  failed: { label: "Failed", tone: "clay", dot: false },
  expired: { label: "Expired", tone: "neutral", dot: false },
};

function isStatus(value: string): value is ProjectDelegationStatus {
  return (STATUSES as readonly string[]).includes(value);
}

function utcStamp(value: string | null): string {
  if (!value) return "—";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "—" : `${parsed.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function phaseLabel(phase: string | null): string {
  return phase ? phase.charAt(0).toUpperCase() + phase.slice(1) : "Workflow";
}

function isExpired(run: ProjectDelegationDTO): boolean {
  return run.status === "awaiting_approval" && run.approvalExpiresAt !== null && Date.parse(run.approvalExpiresAt) <= Date.now();
}

export default async function ProjectDelegationsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const access = await requireStaffAccess();
  if (access.mode === "demo") {
    return (
      <div className="mx-auto w-full max-w-[1080px] px-4 py-8 sm:px-8 lg:py-12">
        <PageHeader eyebrow="Control" title="Project delegations">
          Durable project delegation and its human approval gate require a real staff session.
        </PageHeader>
        <p className="mt-4 rounded-xl bg-sun-100 px-3 py-2 text-[13px] font-medium text-sun-800">
          Authentication is disabled in this process. Sign in with the workspace account before reviewing a
          delegation.
        </p>
      </div>
    );
  }

  const enabled = projectDelegationEnabled();
  const params = await searchParams;
  const requested = typeof params.status === "string" ? params.status : "";
  const status = isStatus(requested) ? requested : undefined;
  const all = enabled ? await listProjectDelegations(100).catch(() => []) : [];
  const rows = status ? all.filter((run) => run.status === status) : all;
  const counts = Object.fromEntries(STATUSES.map((key) => [key, all.filter((run) => run.status === key).length])) as Record<ProjectDelegationStatus, number>;

  return (
    <div className="mx-auto w-full max-w-[1180px] px-4 py-8 sm:px-8 lg:py-12">
      <PageHeader
        eyebrow="Control"
        title="Project delegations"
        aside={
          <div className="flex flex-wrap items-center gap-2">
            <LiveRefresh intervalMs={15_000} />
            <Link href="/dashboard" className="btn btn-sm btn-outline">
              Projects
              <ArrowUpRight size={13} aria-hidden="true" />
            </Link>
          </div>
        }
      >
        Durable CTO-and-lead kickoff runs queued by project creation. The CTO selects and matches the
        workflow steps, discusses the kickoff with the lead, and waits for a human decision before any
        report or staffing write.
      </PageHeader>

      {!enabled ? (
        <section className="card mt-6 p-5">
          <div className="flex items-start gap-3">
            <ShieldCheck size={18} className="mt-0.5 shrink-0 text-sun-800" aria-hidden="true" />
            <div>
              <h2 className="font-display text-[15px] font-bold">Durable delegation is disabled</h2>
              <p className="mt-1 text-[13px] leading-relaxed text-ink-2">
                Set <code className="font-mono text-[12px]">SDLC_PROJECT_DELEGATION_ENABLED=true</code> and run{" "}
                <code className="font-mono text-[12px]">npm run project:delegation-worker:watch</code> to process
                queued runs continuously. Nothing is queued while the flag is off.
              </p>
            </div>
          </div>
        </section>
      ) : (
        <>
          <nav aria-label="Filter project delegations by status" className="mt-4 flex flex-wrap gap-1.5">
            <Link
              href="/delegations"
              aria-current={status === undefined ? "page" : undefined}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-[12px] font-semibold transition-colors ${
                status === undefined ? "border-ink bg-ink text-on-ink" : "border-line-2 bg-surface text-ink-2 hover:border-ink-3 hover:text-ink"
              }`}
            >
              All <span className={`font-mono text-[10px] ${status === undefined ? "opacity-70" : "text-ink-3"}`}>{all.length}</span>
            </Link>
            {STATUSES.map((key) => {
              const active = status === key;
              return (
                <Link
                  key={key}
                  href={`/delegations?status=${key}`}
                  aria-current={active ? "page" : undefined}
                  className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-[12px] font-semibold transition-colors ${
                    active ? "border-ink bg-ink text-on-ink" : "border-line-2 bg-surface text-ink-2 hover:border-ink-3 hover:text-ink"
                  }`}
                >
                  {STATUS_META[key].label}
                  <span className={`font-mono text-[10px] ${active ? "opacity-70" : "text-ink-3"}`}>{counts[key]}</span>
                </Link>
              );
            })}
          </nav>

          <p className="mt-4 text-[12px] text-ink-3">
            {rows.length === 1 ? "1 delegation" : `${rows.length} delegations`} in this view
            {status ? ` · filtered to ${STATUS_META[status].label.toLowerCase()}` : " · newest first"}
          </p>

          {rows.length === 0 ? (
            <p className="mt-3 rounded-xl border border-dashed border-line-2 p-6 text-center text-[13px] text-ink-2">
              No project delegation matches this filter. New projects queue one when the flag is enabled.
            </p>
          ) : (
            <ul className="mt-3 space-y-3">
              {rows.map((run) => {
                const meta = STATUS_META[run.status];
                const expired = isExpired(run);
                return (
                  <li key={run.runId}>
                    <article className="card p-4 sm:p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-md bg-paper px-1.5 py-0.5 font-mono text-[11px] font-semibold text-ink-2 ring-1 ring-line ring-inset">
                              {run.projectCode || "PROJECT"}
                            </span>
                            <h2 className="text-[15px] font-semibold">{run.projectName || "Deleted project"}</h2>
                            <Chip tone={expired ? "neutral" : meta.tone} dot={!expired && meta.dot}>
                              {expired ? "Expired" : meta.label}
                            </Chip>
                          </div>
                          <p className="mt-1 text-[12px] text-ink-3">
                            Workflow: {run.workflowName || "—"} · requested {utcStamp(run.createdAt)}
                            {run.approvalExpiresAt ? ` · expires ${utcStamp(run.approvalExpiresAt)}` : ""}
                          </p>
                        </div>
                        <span className="font-mono text-[10px] break-all text-ink-3" title={run.runId}>
                          {run.runId.slice(0, 8)}…
                        </span>
                      </div>

                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        <p className="flex items-center gap-1.5 text-[12px] text-ink-2">
                          <Bot size={13} className="shrink-0 text-mint-700" aria-hidden="true" />
                          CTO: <strong className="font-semibold text-ink">{run.ctoName || "not resolved"}</strong>
                        </p>
                        <p className="flex items-center gap-1.5 text-[12px] text-ink-2">
                          <GitBranch size={13} className="shrink-0 text-mint-700" aria-hidden="true" />
                          Lead: <strong className="font-semibold text-ink">{run.leadName || "not resolved"}</strong>
                        </p>
                      </div>

                      {run.steps.length > 0 && (
                        <div className="mt-3 rounded-xl border border-line bg-paper/60 p-3">
                          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-ink-2">
                            <Workflow size={13} aria-hidden="true" />
                            Delegated workflow steps
                          </p>
                          <ol className="mt-1.5 space-y-1 text-[12px] text-ink-2">
                            {run.steps.map((step, index) => (
                              <li key={`${run.runId}-${step.key}-${index}`} className="flex flex-wrap items-baseline gap-x-2">
                                <span className="font-mono text-[10px] text-ink-3">{index + 1}</span>
                                <span className="font-medium text-ink">{step.label}</span>
                                <span className="text-ink-3">· {phaseLabel(step.phase)} · {step.agentName || "unassigned"}</span>
                                {step.skills.length > 0 && <span className="text-[10px] text-ink-3">Skills: {step.skills.join(", ")}</span>}
                              </li>
                            ))}
                          </ol>
                        </div>
                      )}

                      {(run.summary || run.body) && (
                        <details className="mt-3 rounded-xl border border-line bg-surface px-3 py-2" open={run.status === "awaiting_approval"}>
                          <summary className="cursor-pointer text-[12px] font-semibold text-ink">
                            Initial kickoff document
                          </summary>
                          {run.summary && <p className="mt-2 text-[13px] font-semibold text-ink">{run.summary}</p>}
                          <pre className="mt-2 max-h-80 overflow-auto rounded-lg bg-paper p-3 font-mono text-[11px] leading-5 whitespace-pre-wrap text-ink ring-1 ring-line">
                            {run.body}
                          </pre>
                          <p className="mt-1 text-[11px] text-ink-3">
                            {run.source === "model" ? run.sourceLabel || "Model-generated" : run.sourceLabel || "Local fallback"}
                          </p>
                        </details>
                      )}

                      {run.transcript.length > 0 && (
                        <details className="mt-2 rounded-xl border border-line bg-paper/60 px-3 py-2">
                          <summary className="cursor-pointer text-[12px] font-semibold text-ink-2">
                            A2A discussion · {run.transcript.length} message{run.transcript.length === 1 ? "" : "s"}
                          </summary>
                          <ul className="thin-scroll mt-2 max-h-64 space-y-2 overflow-y-auto pr-1">
                            {run.transcript.map((line, index) => (
                              <li key={`${run.runId}-line-${index}`} className="text-[12px] leading-relaxed">
                                <span className="font-semibold text-ink">{line.name}</span>{" "}
                                <span className="text-ink-3">· {line.role}</span>
                                <span className="mt-0.5 block text-ink-2">{line.text}</span>
                              </li>
                            ))}
                          </ul>
                        </details>
                      )}

                      <section className="mt-3 rounded-xl border border-line bg-paper/50 p-3" aria-label="PH lifecycle gate state">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-[12px] font-semibold text-ink">PH lifecycle gates</p>
                          <Chip tone={run.lifecycleStatus === "awaiting_gate" ? "sun" : run.lifecycleStatus === "completed" ? "mint" : run.lifecycleStatus === "held" || run.lifecycleStatus === "rejected" || run.lifecycleStatus === "cancelled" ? "clay" : "neutral"}>
                            {run.lifecycleStatus.replace(/_/g, " ")}
                          </Chip>
                        </div>
                        <p className="mt-1 text-[11px] text-ink-3">
                          Route: {run.lifecycleRoute.join(" → ")} · {run.lifecyclePhase ? `current gate ${run.lifecyclePhase} · version ${run.lifecycleGateVersion}` : "no active phase"}
                        </p>
                        {run.lifecycleStatus === "not_started" && run.status === "approved" && (
                          <div className="mt-2"><StartProjectLifecycleButton runId={run.runId} /></div>
                        )}
                        {run.lifecycleStatus === "awaiting_gate" && run.lifecyclePhase && (
                          <ProjectLifecycleGateActions key={`${run.runId}-${run.lifecyclePhase}-${run.lifecycleGateVersion}`} runId={run.runId} phase={run.lifecyclePhase} gateVersion={run.lifecycleGateVersion} />
                        )}
                        {run.lifecycleStatus === "held" && run.lifecyclePhase && (
                          <ProjectLifecycleGateActions key={`${run.runId}-held-${run.lifecyclePhase}-${run.lifecycleGateVersion}`} runId={run.runId} phase={run.lifecyclePhase} gateVersion={run.lifecycleGateVersion} held />
                        )}
                        <p className="mt-2 text-[10px] text-ink-3">The PH route is code-owned and separate from the project’s seven SDLC phases. Approval does not assert tests, compliance, or external work.</p>
                      </section>

                      {run.decisionNote && (
                        <p className="mt-2 text-[12px] text-ink-2">Decision note: {run.decisionNote}</p>
                      )}
                      {run.errorDetail && <p className="mt-2 text-[12px] font-medium text-clay-800">{run.errorDetail}</p>}

                      {run.status === "awaiting_approval" && !expired && (
                        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
                          <ProjectDelegationActions runId={run.runId} projectCode={run.projectCode || run.projectName} />
                          <span className="text-[11px] text-ink-3">
                            Approving writes the planning report and applies the selected team/phase owners.
                          </span>
                        </div>
                      )}
                      {run.status === "queued" && (
                        <p className="mt-3 border-t border-line pt-3 text-[11px] text-ink-3">
                          Waiting for the worker: <code className="font-mono">npm run project:delegation-worker:watch</code>
                        </p>
                      )}
                    </article>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
