"use client";

import { ArrowUpRight, Sparkles } from "lucide-react";
import Link from "next/link";
import { Chip, PageHeader } from "@/components/ui";
import type { VisitorDTO } from "../../domain/visitor";
import type { MeetingDTO } from "@/features/meetings";
import type { GuideWorkspaceProps } from "@/features/workspace/ui/guide/guide-props";
import { GuideOverviewSection, GuideOfficeSection, GuideVisitorsSection } from "./GuideIntroSections";
import { GuideLiveSection } from "./GuideLiveSection";
import { GuideAccessSection, GuideEmployeeSection, GuideAgentsSection } from "./GuideAccessSections";
import { GuideSkillsSection, GuideContextsSection, GuideHierarchySection } from "./GuideKnowledgeSections";
import { GuideProjectsSection, GuideStylesSection, GuideManagementSection } from "./GuideProjectsSections";
import { GuideRiskSection, GuideChatSection } from "./GuideRiskChatSections";
import { GuideInboxSection, GuideAuditSection } from "./GuideCommsSections";
import { GuideAiCallsSection, GuideFinanceSection } from "./GuideAiSections";
import { GuideForecastSection, GuideProvidersSection, GuideDataSection } from "./GuideOpsSections";
import { GuideToolsSection } from "./GuideToolsSection";

const CONTENTS = [
  { id: "overview", label: "Overview" },
  { id: "live", label: "Live workspace" },
  { id: "office", label: "Office" },
  { id: "visitors", label: "Visitors" },
  { id: "access", label: "Access & guest tour" },
  { id: "employee", label: "Employee view" },
  { id: "agents", label: "Agents & models" },
  { id: "skills", label: "Skills" },
  { id: "contexts", label: "Context" },
  { id: "hierarchy", label: "Hierarchy & meetings" },
  { id: "projects", label: "Projects & SDLC" },
  { id: "styles", label: "Management styles" },
  { id: "management", label: "Management dashboard" },
  { id: "inbox", label: "Inbox" },
  { id: "audit", label: "Audit log" },
  { id: "ai-calls", label: "AI call observability" },
  { id: "tools", label: "Tool harness & approvals" },
  { id: "finance", label: "Finance & budget" },
  { id: "forecast", label: "Finance forecast" },
  { id: "chat", label: "Chat & memory" },
  { id: "providers", label: "Provider shaping" },
  { id: "data", label: "Data & guardrails" },
];

export default function GuideView({
  workspace,
  meetings,
  visitors,
  inbox,
}: {
  workspace: GuideWorkspaceProps;
  meetings: MeetingDTO[];
  visitors: VisitorDTO[];
  inbox: { agentName: string; unread: number; total: number } | null;
}) {
  // Every figure on this page is read from the workspace, not written into the copy.
  const liveProjects = workspace.projects.filter((project) => !project.archivedAt);
  const definedSkills = workspace.skills.filter((skill) => skill.definition.trim()).length;
  const assignments = workspace.skills.reduce((sum, skill) => sum + skill.agentCount, 0);
  const recordedSprints = liveProjects.reduce((sum, project) => sum + project.sprints.length, 0);
  const closedSprints = liveProjects.reduce(
    (sum, project) => sum + project.sprints.filter((sprint) => sprint.status === "closed").length,
    0,
  );
  const onSite = visitors.filter((visitor) => !visitor.checkedOutAt).length;
  const budgetTotal = workspace.budgets.reduce((sum, budget) => sum + budget.budgetMinor, 0);
  const ledgerTotal = workspace.financeEntries.reduce((sum, entry) => sum + entry.amountMinor, 0);
  const revenueTotal = workspace.revenueEntries.reduce((sum, entry) => sum + entry.amountMinor, 0);
  const sharedSections = [
    workspace.sharedContext.includeProjects ? "projects" : null,
    workspace.sharedContext.includeActivity ? "activity" : null,
    workspace.sharedContext.includeMeetings ? "meetings" : null,
  ].filter(Boolean) as string[];

  return (
    <div className="mx-auto w-full max-w-[1240px] px-4 py-8 sm:px-8 lg:py-12">
      <PageHeader eyebrow="Guide" title="How RIMORA works, feature by feature">
        A simulation of an enterprise: a walkable headquarters, bots with models, skills and ranks, real visitor check-ins, and a
        governed project portfolio. This page explains every feature and the logic behind it. The Mermaid charts have
        their own <Link href="/visual-guide" className="font-semibold text-mint-800 hover:underline">visual guide</Link>,
        and the meeting, SDLC and multi-agent orchestration diagrams live on{" "}
        <Link href="/workflow" className="font-semibold text-mint-800 hover:underline">workflow</Link>.
      </PageHeader>

      <div className="mt-4 flex flex-wrap gap-2 text-[12px]">
        <Chip tone="mint" dot>
          Workspace: SQLite / libSQL
        </Chip>
        <Chip tone="lake">Five management styles</Chip>
        <Chip tone="plum">Seven SDLC phases</Chip>
        <Chip tone="neutral">Local fallback when no model key</Chip>
        <Chip tone="mint">{liveProjects.length} live projects · {workspace.skills.length} skills · {workspace.contexts.length} contexts</Chip>
      </div>

      <nav aria-label="Guide contents" className="mt-5 rounded-2xl border border-line bg-surface p-3">
        <p className="eyebrow mb-2">Contents</p>
        <ul className="flex flex-wrap gap-1.5">
          {CONTENTS.map((entry) => (
            <li key={entry.id}>
              <a
                href={`#${entry.id}`}
                className="inline-flex rounded-full bg-paper px-2.5 py-1 text-[12px] font-semibold text-ink-2 ring-1 ring-line ring-inset transition-colors hover:bg-mint-100 hover:text-mint-800"
              >
                {entry.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className="mt-5 space-y-5">
        <GuideOverviewSection />
        <GuideLiveSection workspace={workspace} meetings={meetings} visitors={visitors} inbox={inbox} liveProjects={liveProjects} definedSkills={definedSkills} assignments={assignments} recordedSprints={recordedSprints} closedSprints={closedSprints} onSite={onSite} budgetTotal={budgetTotal} ledgerTotal={ledgerTotal} revenueTotal={revenueTotal} sharedSections={sharedSections} />
        <GuideOfficeSection />
        <GuideVisitorsSection />
        <GuideAccessSection />
        <GuideEmployeeSection />
        <GuideAgentsSection />
        <GuideSkillsSection workspace={workspace} definedSkills={definedSkills} />
        <GuideContextsSection workspace={workspace} sharedSections={sharedSections} />
        <GuideHierarchySection />
        <GuideProjectsSection />
        <GuideStylesSection />
        <GuideManagementSection />
        <GuideRiskSection />
        <GuideChatSection />
        <GuideInboxSection />
        <GuideAuditSection />
        <GuideAiCallsSection />
        <GuideFinanceSection />
        <GuideForecastSection />
        <GuideProvidersSection />
        <GuideDataSection />
        <GuideToolsSection />
      </div>

      <footer className="mt-6 flex flex-wrap items-center justify-between gap-2 text-[12px] text-ink-2">
        <p className="flex items-center gap-1.5">
          <Sparkles size={14} className="text-mint-700" aria-hidden="true" />
          Everything here is simulated from workspace records.
        </p>
        <Link href="/management" className="inline-flex items-center gap-1 font-semibold text-mint-800 hover:underline">
          Open the management dashboard <ArrowUpRight size={12} aria-hidden="true" />
        </Link>
      </footer>
    </div>
  );
}
