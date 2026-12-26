"use client";

import { CalendarRange, Columns3, Gauge } from "lucide-react";
import Link from "next/link";
import { MANAGEMENT_STYLE_LIST } from "@/features/projects";;
import { SDLC_PHASES } from "@/shared/sdlc";
import { Bullets, Key, Section } from "./guide-shared";

const STYLE_ICON = {
  gantt: CalendarRange,
  scrum: Gauge,
  kanban: Columns3,
  hybrid: CalendarRange,
} as const;
export function GuideProjectsSection() {
  return (
    <Section id="projects" eyebrow="Feature" title="Projects, the seven SDLC phases and governance">
      <p>
        Every project carries all seven phases, following IBM&apos;s SDLC:{" "}
        {SDLC_PHASES.map((phase) => phase.name).join(", ")}. Phase status is{" "}
        <em>not started, in progress, in review</em> or <em>completed</em>; completing a phase starts the next one. Reviews and
        reports are generated per phase, kept as history, and written by the operator&apos;s model when a key exists — otherwise
        deterministically from workspace facts and labelled local.
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-xl border border-line bg-paper p-3">
          <p className="text-[12px] font-semibold text-ink">Two operator views</p>
          <ul className="mt-1.5 space-y-1 text-[12px]">
            <li>
              <Key>CTO</Key> opens and archives any project (priority levels 1–2 included) and asks IT Management for status
              updates.
            </li>
            <li>
              <Key>IT Management</Key> (Manager, GM, VP) opens and archives level 3–5 or bug-fix projects, staffs the team and
              moves the phases.
            </li>
            <li>The cookie only selects a simulated view; every rule is re-checked server-side.</li>
          </ul>
        </div>
        <div className="rounded-xl border border-line bg-paper p-3">
          <p className="text-[12px] font-semibold text-ink">Controls that keep the board honest</p>
          <ul className="mt-1.5 space-y-1 text-[12px]">
            <li>
              <Key>Priority</Key> 1 (critical) to 5 (backlog); the label is derived from the number.
            </li>
            <li>
              <Key>Type</Key> project or bug fix / patch.
            </li>
            <li>
              <Key>Load limit.</Key> A bot is on at most the CEO-configured number of active projects (default 5).
            </li>
            <li>
              <Key>Archive, not delete.</Key> Removing a project keeps every phase, review, report, request and activity entry.
            </li>
            <li>
              <Key>Audit trail.</Key> Every create, archive, restore, staffing change, phase move, review, request and style
              change is logged.
            </li>
          </ul>
        </div>
      </div>
      <p>
        <Key>Independent phase gates.</Key> With <code className="font-mono text-[12px]">SDLC_PHASE_GATES_ENABLED=true</code>, completing a phase
        requires current deterministic evidence, a server-resolved independent reviewer, and an append-only staff decision bound to
        the exact evidence digest. The next phase starts only in the same guarded transaction. Risk acceptance is separately flagged
        and bounded to one emitted finding. Local, fan-out, and model reviews are labelled <strong>Advisory — not approval</strong>;
        they cannot approve, complete, advance, or accept risk. Demo mode has no human authority. Flags off keep the legacy lifecycle.
      </p>
      <p>
        <Key>CR-workflow dogfooding.</Key> With <code className="font-mono text-[12px]">SDLC_CR_DOGFOOD_ENABLED=true</code> (and{" "}
        <code className="font-mono text-[12px]">SDLC_DELEGATION_ENABLED=true</code> for child stages), the repository&apos;s own change-request
        stages — read-only triage drafting, governed UTC-stamped plan drafting, and spawn-free §8 verification evidence — run under
        subordinate 3A identities and record transitions in the append-only <code className="font-mono text-[12px]">cr_workflow_events</code> ledger.
        Code implementation stays human/branch-based (P-2 boundary), repair loops cap at three server-derived failures before escalating to a human,
        and every governance decision (scope approval, Plan Approval, PR merge, release, risk acceptance, flag changes) remains strictly human.
      </p>
      <p>
        The dashboard&apos;s stand-up collects each member&apos;s update from their tasks and has the lead&apos;s model summarise it. Health
        is derived, never typed in: progress against the expected pace, blocked tasks and the deadline decide whether a project
        is on track, at risk or off track.
      </p>
    </Section>
  );
}

export function GuideStylesSection() {
  return (
    <Section id="styles" eyebrow="Project management" title="Five key management styles">
      <p>
        The project management style is a second dimension on top of the seven phases. It decides how the phases are grouped
        into stages, which gate closes each one, which ceremonies and artifacts the team keeps, and which visualisation
        management reads. A style is chosen when a project is opened and can be changed from the project&apos;s detail panel.
      </p>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {MANAGEMENT_STYLE_LIST.map((style) => {
          const Icon = STYLE_ICON[style.visualization];
          return (
            <div key={style.key} className="rounded-xl border border-line bg-paper p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[13px] font-bold text-ink">{style.name}</p>
                <Icon size={14} className="text-ink-3" aria-hidden="true" />
              </div>
              <p className="mt-1 text-[12px] leading-relaxed">{style.tagline}.</p>
              <p className="mt-1.5 text-[11px] leading-relaxed text-ink-3">
                <Key>{style.stages.length} stages</Key> · {style.governance}
              </p>
              <p className="mt-1.5 text-[11px] leading-relaxed text-ink-2">
                <Key>Example:</Key> {style.example.name} — {style.example.summary}
              </p>
              <ol className="mt-2 space-y-0.5 text-[11px] text-ink-3">
                {style.stages.map((stage, index) => (
                  <li key={stage.name} className="truncate" title={stage.gate}>
                    <span className="mr-1 font-mono text-[10px]">{index + 1}</span>
                    {stage.name}
                  </li>
                ))}
              </ol>
            </div>
          );
        })}
      </div>
      <p className="rounded-xl bg-lake-100/60 px-3 py-2 text-[12px] text-lake-800">
        The seven SDLC phases are identical in every style — no phase is added or removed. See the full lifecycle
        on the{" "}
        <Link href="/workflow" className="font-semibold underline underline-offset-2">
          workflow page
        </Link>{" "}
        and the style overlay in the{" "}
        <Link href="/visual-guide" className="font-semibold underline underline-offset-2">
          visual guide
        </Link>
        .
      </p>
    </Section>
  );
}

export function GuideManagementSection() {
  return (
    <Section id="management" eyebrow="Reporting" title="The management dashboard">
      <p>
        <Link href="/management" className="font-semibold text-mint-800 hover:underline">
          /management
        </Link>{" "}
        is where management sees the portfolio through the lens of the five styles. Pick a style in the switcher and the page
        shows that style&apos;s explainer, its stages and gates, and the matching chart for every project using it.
      </p>
      <Bullets
        items={[
          <>
            <Key>Gantt chart (PRINCE2, Waterfall, Hybrid).</Key> Each row is a style stage, split into its SDLC phase bars, with a
            diamond for the gate and a finish-to-start connector to the stage before. A today line marks current position.
            Dates are spread evenly across the project window because the workspace stores phase status, not phase dates.
          </>,
          <>
            <Key>Milestones.</Key> The gate list under each Gantt names the milestone, its stage, its date and its status.
          </>,
          <>
            <Key>Scrum dashboard (Agile).</Key> The sprint the project is in today, a burndown built from the recorded
            snapshots, committed/delivered points, <em>recorded</em> velocity (the average of closed sprints), the sprint
            history table, the backlog by column and the latest stand-up. Running a stand-up writes the day&apos;s burndown
            point; a new sprint closes the old one, which is what gives velocity its record.
          </>,
          <>
            <Key>Kanban board (Lean, plus the Hybrid delivery lane).</Key> Real task cards in five columns with the style&apos;s
            work-in-progress limits. A column over its limit is flagged so management sees flow pressure.
          </>,
          <>
            <Key>Worked examples.</Key> Every style shows a clearly labelled example when no live project uses it yet, so the five
            styles can always be compared.
          </>,
          <>
            <Key>Two operator lenses.</Key> The same portfolio reads differently by role. The <Key>CTO lens</Key> lists
            level 1–2 work, open status requests and the closing gates; the <Key>IT Management lens</Key> lists today&apos;s
            blockers, live sprints, stand-up times and who is at their project limit.
          </>,
          <>
            <Key>Deep links.</Key> A project&apos;s style chip opens the dashboard on that style and project:{" "}
            <code className="font-mono text-[12px]">/management?style=agile&amp;project=4</code>.
          </>,
        ]}
      />
    </Section>
  );
}
