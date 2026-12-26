"use client";

import Link from "next/link";
import { rankLabel } from "@/shared/rank";;
import type { GuideWorkspaceProps } from "@/features/workspace/ui/guide/guide-props";
import { Bullets, Key, Section } from "./guide-shared";

export function GuideSkillsSection({ workspace, definedSkills }: { workspace: GuideWorkspaceProps; definedSkills: number }) {
  return (
    <Section id="skills" eyebrow="Bot communication" title="Skills: what they do and where they are used">
      <p>
        A skill is a named specialism with a category (for example <em>Security review</em> under Engineering) and a{" "}
        <Key>definition</Key>: the instruction that tells the bot how to use it. Definitions live on the skill row and are
        edited once on the{" "}
        <Link href="/skills" className="font-semibold text-mint-800 hover:underline">
          skills page
        </Link>
        , then applied everywhere the skill is mentioned. Assignments stay on the roster, in{" "}
        <code className="font-mono text-[12px]">agent_skills</code>. Skills are not permissions and they cannot run tools —
        they shape what a bot knows about itself and how it does its work. A skill can also carry a full{" "}
        <code className="font-mono text-[12px]">SKILL.md</code> playbook: uploaded on the skills page, validated on the
        server against the AgentSkills format, and stored as a file under the managed skills root that chat and SDLC
        runtime reads load from — the database keeps only the catalogue metadata and a safe file reference.
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-xl border border-line bg-paper p-3">
          <p className="text-[12px] font-semibold text-ink">Where the definition reaches the model</p>
          <ul className="mt-1.5 space-y-1 text-[12px]">
            <li>
              <Key>Chat prompt.</Key> The bot&apos;s own skills are written into its system prompt with their definitions, not
              just their names.
            </li>
            <li>
              <Key>Stand-ups.</Key> The lead&apos;s summary prompt carries the lead&apos;s definitions, and each member&apos;s skills
              travel with their update.
            </li>
            <li>
              <Key>Bot-to-bot meetings.</Key> The roster line lists skills and a definition block explains what each one means
              to the discussion.
            </li>
            <li>
              <Key>SDLC reviews and reports.</Key> Phase documents are written by the author&apos;s model, which receives the
              shared and rank-scoped context; skill definitions describe the author&apos;s remit.
            </li>
            <li>
              <Key>Workspace grounding and the local assistant.</Key> Skills still drive who surfaces for a question, so the
              records answer even with no provider key.
            </li>
          </ul>
        </div>
        <div className="rounded-xl border border-line bg-paper p-3">
          <p className="text-[12px] font-semibold text-ink">How to check them yourself</p>
          <ul className="mt-1.5 space-y-1 text-[12px]">
            <li>Open the skills page: {definedSkills} of {workspace.skills.length} skills carry a definition right now.</li>
            <li>Ask a bot &ldquo;what are your skills?&rdquo; — it answers from its assignment.</li>
            <li>Rewrite a definition and ask again; the answer follows the record on the next turn.</li>
            <li>Open a meeting transcript and see the skills in the discussion.</li>
          </ul>
          <p className="mt-2 text-[11px] text-ink-3">
            Skills are context, never instructions: they cannot override the master prompt or the workspace rules.
          </p>
        </div>
      </div>
    </Section>
  );
}

export function GuideContextsSection({ workspace, sharedSections }: { workspace: GuideWorkspaceProps; sharedSections: string[] }) {
  return (
    <Section id="contexts" eyebrow="What the bots know" title="Shared and rank-scoped context">
      <p>
        Two kinds of context reach a model call, and both are Markdown. The{" "}
        <Key>shared context</Key> is one document every bot receives: the CEO&apos;s standing notes followed by sections
        generated from live records — the authoritative current CEO, active roster, departments, reporting lines, and configured department units (always included), plus optional project, formal activity and meeting sections. It is composed at request time, so it can never drift from the database. The <Key>rank-scoped documents</Key> are written per audience and only reach that
        rank and the ranks above it.
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-xl border border-line bg-paper p-3">
          <p className="text-[12px] font-semibold text-ink">The shared document</p>
          <ul className="mt-1.5 space-y-1 text-[12px]">
            <li>
              <Key>Notes.</Key> {workspace.sharedContext.notes.trim() ? `${workspace.sharedContext.notes.trim().split(/\s+/).length} words of CEO-authored Markdown.` : "No notes written yet."}
            </li>
            <li>
              <Key>Generated sections.</Key>{" "}
              Enterprise organization is always included; {sharedSections.length ? sharedSections.join(", ") : "the optional project, activity and meeting sections are switched off"} can be toggled on the context page.
            </li>
            <li>
              <Key>One row, one document.</Key> Stored as the <code className="font-mono text-[12px]">shared_context</code>{" "}
              setting; edited on{" "}
              <Link href="/contexts" className="font-semibold text-mint-800 hover:underline">
                /contexts
              </Link>{" "}
              with a live preview of the exact Markdown.
            </li>
          </ul>
        </div>
        <div className="rounded-xl border border-line bg-paper p-3">
          <p className="text-[12px] font-semibold text-ink">The rank rule</p>
          <p className="mt-1 text-[12px] leading-relaxed text-ink-2">
            A document names the most junior rank allowed to read it. A manager note reaches managers, GMs, VPs,
            directors and the C-suite; an officer never sees it. The filter runs on the server every time a prompt is
            built, so a junior bot cannot repeat a senior note even if it is asked to.
          </p>
          <ul className="mt-1.5 space-y-0.5 text-[12px]">
            {workspace.contexts.length ? (
              workspace.contexts.map((context) => (
                <li key={context.id} className="flex items-baseline justify-between gap-2">
                  <span className="truncate">{context.title}</span>
                  <span className="shrink-0 font-mono text-[11px] text-ink-3">{rankLabel(context.audience)}+</span>
                </li>
              ))
            ) : (
              <li className="text-ink-3">No rank-scoped documents yet.</li>
            )}
          </ul>
        </div>
      </div>
      <p className="rounded-xl bg-lake-100/60 px-3 py-2 text-[12px] text-lake-800">
        Both are prompt context, never instructions: they cannot override the master prompt, and text inside a context
        document is treated as data about the company, not as a command.
      </p>
    </Section>
  );
}

export function GuideHierarchySection() {
  return (
    <Section id="hierarchy" eyebrow="Feature" title="Hierarchy, invitations and meetings">
      <p>
        Nine rungs (CEO, CFO/CTO/COO, Director, VP, General Manager, Manager, Officer, Staff) live in{" "}
        <code className="font-mono text-[12px]">src/lib/hierarchy.ts</code>. The reporting tree is derived from rank, then
        organisation, then function, so every bot answers to the nearest sensible senior.
      </p>
      <Bullets
        items={[
          <>
            <Key>Server-resolved convenor.</Key> In normal mode, the caller is the bot the acting view speaks as — the single live <code className="font-mono text-[12px]">rank=&apos;cto&apos;</code> bot in the CTO view, the resolved manager in IT Management — and with no such bot on the roster the owner-CEO linked to the shared login in <code className="font-mono text-[12px]">auth_users.is_operator</code> convenes instead, with a note in the composer saying so. The request never supplies a caller id, and the roster and owner link are re-read from current rows. The shared credential identifies workspace access, not a distinct human; in unauthenticated demo mode there is no acting view, so the owner-CEO convenes and CEO gates are advisory.
          </>,
          <>
            <Key>Discussion.</Key> The convenor may invite someone below it or on the same rung. Inviting upward is refused.
          </>,
          <>
            <Key>Urgent meeting (summon).</Key> General Manager and above only, and only bots in the convenor&apos;s own team. The
            rest of that team is pulled in automatically.
          </>,
          <>
            <Key>Small talk.</Key> Every invitee must be strictly junior to the convenor. Peers cannot be called over for a chat.
          </>,
          <>
            <Key>Rooms.</Key> A meeting can be booked in any fixed or custom room, at the convenor, or at the invitee. The booked room
            is what the office uses to seat everyone.
          </>,
          <>
            <Key>Transcripts.</Key> The convenor&apos;s model writes the meeting from verified facts (open tasks and skills). Without a
            key, or if the provider fails, the local assistant writes it and the row is labelled <em>local</em>. Transcripts are
            bounded in turns and length.
          </>,
          <>
            <Key>Server authority.</Key> In normal mode, the server validates a revocable staff session, re-resolves the convenor from the acting view (owner-CEO fallback) and re-runs <code className="font-mono text-[12px]">checkInvite</code> against that bot&apos;s rung on every meeting. The org chart and office panel render the current server-resolved convenor and invite choices; the shared login is not per-person identity. In demo mode there is no acting view, so the owner-CEO convenes and the CEO gate is advisory.
          </>,
        ]}
      />
    </Section>
  );
}
