"use client";

import { Activity, BadgeCheck, Bell, Bot, Building2, CalendarRange, Eye, LayoutDashboard, Network, Ruler, ScrollText, ShieldCheck, Sparkles, Users, Wallet, Workflow } from "lucide-react";
import Link from "next/link";
import { Bullets, Key, Section } from "./guide-shared";

/** Page catalogue shown in the overview section (moved from GuideView, slice 4ac). */
const PAGES = [
  { href: "/", label: "Office", icon: Building2, what: "Walk the 3D headquarters, watch the bots, chat with one, hold a meeting." },
  { href: "/dashboard", label: "Projects", icon: LayoutDashboard, what: "The project board: tasks, seven SDLC phases, reviews, staffing and governance." },
  { href: "/management", label: "Management", icon: CalendarRange, what: "The five management styles with a Gantt, Scrum dashboard or Kanban board." },
  { href: "/floorplan", label: "Floor", icon: Ruler, what: "Edit rooms, doorways, walls, furniture, workstations and seating assignments with a live 3D preview." },
  { href: "/agents", label: "Agents", icon: Bot, what: "The CEO console: roster, models, hours, prompt and policy." },
  { href: "/staffing", label: "Staffing", icon: Users, what: "Department targets, required bot headcount and company dress-code schedules." },
  { href: "/skills", label: "Skills", icon: Sparkles, what: "The skill library: what each skill means for the bot that carries it." },
  { href: "/contexts", label: "Context", icon: ShieldCheck, what: "The shared Markdown context and the rank-scoped documents each bot may read." },
  { href: "/notifications", label: "Inbox", icon: Bell, what: "Per-bot notifications written by real events, with unread and dismiss." },
  { href: "/tool-approvals", label: "Tool approvals", icon: ShieldCheck, what: "Review a pending tool request and decide it once; nothing runs from a link click alone." },
  { href: "/chat-tool-gates", label: "Chat tool gates", icon: ShieldCheck, what: "Configure which ranks can use specific chat tools; writes still queue for a human approval decision." },
  { href: "/audit", label: "Audit", icon: ScrollText, what: "Seven append-only trails in one list, with filters, CSV export and a retention policy that archives without deleting." },
  { href: "/ai-calls", label: "AI Calls", icon: Activity, what: "Every model call the harness makes: filters, provider-reported tokens, latency, failures and one-call detail." },
  { href: "/finance", label: "Finance", icon: Wallet, what: "Budgets, the cost and revenue ledgers, committed spend, and a forecast shown as a range with confidence." },
  { href: "/organization", label: "Org", icon: Network, what: "The company ladder, reporting tree and meeting history." },
  { href: "/visitors", label: "Visitors", icon: BadgeCheck, what: "The front-door visitor log, with badge codes and check-out." },
  { href: "/guide", label: "Guide", icon: ShieldCheck, what: "This page." },
  { href: "/workflow", label: "Workflows", icon: Workflow, what: "Visual orchestration diagrams persisted in SQLite, with JSON export and import." },
  { href: "/visual-guide", label: "Visual guide", icon: Eye, what: "The Mermaid chart library, file and clipboard input, and a pan/zoom viewer." },
];

export function GuideOverviewSection() {
  return (
    <Section id="overview" eyebrow="Start here" title="What this workspace is">
      <p>
        RIMORA is a self-contained enterprise simulation. A CEO owns the workspace, a roster of AI bots staffs it, and the
        records they work with — projects, tasks, phases, meetings, visitors, chats — live in the workspace database. Nothing
        here is connected to a real company: the bots are simulated colleagues and the office is a 3D model.
      </p>
      <div className="grid gap-1.5 sm:grid-cols-2">
        {PAGES.map(({ href, label, icon: Icon, what }) => (
          <Link
            key={href}
            href={href}
            className="flex items-start gap-2 rounded-xl border border-line bg-paper px-2.5 py-2 transition-colors hover:border-ink-3"
          >
            <Icon size={15} className="mt-0.5 shrink-0 text-mint-700" aria-hidden="true" />
            <span className="min-w-0">
              <span className="block text-[13px] font-semibold text-ink">
                {label} <span className="font-mono text-[11px] font-normal text-ink-3">{href}</span>
              </span>
              <span className="block text-[11px] leading-snug text-ink-2">{what}</span>
            </span>
          </Link>
        ))}
      </div>
      <p className="rounded-xl bg-mint-50 px-3 py-2 text-[12px] text-mint-800">
        <Key>Quick tour:</Key> open the office and click a bot, then ask it what it is working on. Open the project board, expand a
        project and read its seven phases. Finish a phase as IT Management and watch the next one start. Then open the
        management dashboard and switch between the five styles.
      </p>
    </Section>
  );
}

export function GuideOfficeSection() {
  return (
    <Section id="office" eyebrow="Feature" title="The 3D office">
      <Bullets
        items={[
          <>
            <Key>Walkable floor.</Key> The scene is rendered with Three.js from the saved floor plan. Drag to look around, use the
            room and bot markers to jump to a person or a room, and click a bot to open its panel.
          </>,
          <>
            <Key>The simulated day.</Key> Each bot has a shift start, a break, work minutes, optional overtime, a lunch venue and
            preferences for breakfast and smoke breaks. <code className="font-mono text-[12px]">src/lib/schedule.ts</code> turns
            those into the activity you see (working, stand-up, lunch, overtime, off shift) and where the bot stands.
          </>,
          <>
            <Key>Movement settings.</Key> One public build-time variable sets the movement of every bot:{" "}
            <code className="font-mono text-[12px]">NEXT_PUBLIC_OFFICE_BOT_MOVEMENT</code> accepts{" "}
            <code className="font-mono text-[12px]">full</code> (default),{" "}
            <code className="font-mono text-[12px]">calm</code> (half walking speed and fewer optional walks), or{" "}
            <code className="font-mono text-[12px]">off</code> (every bot stays at its desk, with no walks or
            meetings). The value is compiled into the browser bundle, so rebuild the app after a change.
          </>,
          <>
            <Key>Bots can work around the clock.</Key> Set{" "}
            <code className="font-mono text-[12px]">NEXT_PUBLIC_OFFICE_BOT_ALWAYS_ON=1</code> and every
            bot stays on duty outside its shift, at its own desk. Breakfast, lunch, stand-ups, and
            meetings keep their usual times. Unset keeps the shift behavior. The value is public and
            compiled into the browser bundle, so rebuild the app after a change.
          </>,
          <>
            <Key>Meetings are visible.</Key> When a meeting is booked, the invited bots walk to that room and sit together for a few
            minutes. Discussions show as a discussion, urgent meetings as a summon, small talks as a chat.
          </>,
          <>
            <Key>Dress codes.</Key> The staffing planner schedules company-wide dress-code days. Only the rule for today changes the
            live scene — future rules never leak into today&apos;s presentation.
          </>,
          <>
            <Key>Chat from the floor.</Key> The bot panel holds the conversation, the bot&apos;s model, skills, hours and projects, and
            a chat box. The visitor name field is optional and only ever adds context.
          </>,
          <>
            <Key>Visitors at the door.</Key> The front-of-house bots (Mira at reception, Bastion on the gate) answer front-door
            questions from the same records as everyone else.
          </>,
          <>
            <Key>Workstations are data.</Key> How many desks a room has is saved on its floor plan, not fixed in
            code: on{" "}
            <Link href="/floorplan" className="font-semibold text-mint-800 hover:underline">
              /floorplan
            </Link>{" "}
            a room&apos;s panel adds or removes one workstation at a time. Each seat is one unit of that room&apos;s
            capacity — the CEO office starts with 1, the C-level offices 3, management 4 and the employee floor 8,
            while the Scrum room starts empty — and a room may hold at most 12. Adding a slot puts a desk in the 3D
            office at that spot and bots walk to it through the doorway. Adding or removing saves immediately; a
            workstation a bot is sitting in cannot be removed, and the refusal names the bot, so nobody is re-homed
            or deleted behind your back. Seating a bot in a full room is refused by the server with the room, its
            workstation count and how many bots the plan seats there.
          </>,
          <>
            <Key>Dashboard screens are shortcuts.</Key> A large TV placed on{" "}
            <Link href="/floorplan" className="font-semibold text-mint-800 hover:underline">
              /floorplan
            </Link>{" "}
            is clickable in the 3D office: the screen opens the page it points at — the management dashboard by default, or
            one of ten office pages chosen in the editor. The target is allowlisted and validated when the floor plan is
            saved, so a screen can never point off-site. Every room holding a screen also gets an{" "}
            <em>Open…</em> button in its panel, because a WebGL surface cannot take keyboard focus.
          </>,
        ]}
      />
    </Section>
  );
}

export function GuideVisitorsSection() {
  return (
    <Section id="visitors" eyebrow="Feature" title="Visitors and badges">
      <Bullets
        items={[
          <>
            <Key>Check in.</Key> Staff record the guest&apos;s full name, company (optional), purpose, host and stored gender.
            The workspace creates a badge plus a separate six-character tour pass with an expiry from 1 to 168 hours.
          </>,
          <>
            <Key>Pass management.</Key> The staff-only <Link href="/visitors" className="font-semibold text-mint-800 hover:underline">/visitors</Link> log shows the current pass and expiry only while the visitor remains checked in. Staff can reissue an expired or lost pass; checkout revokes it and clears the code.
          </>,
          <>
            <Key>Host link.</Key> The host must exist in the roster, so a badge always points at a real bot. This is enforced in
            the server action, not just in the form.
          </>,
          <>
            <Key>History.</Key> Checking a visitor out timestamps the departure but never deletes the visit record. Access codes are not part of shared visitor DTOs.
          </>,
        ]}
      />
    </Section>
  );
}
