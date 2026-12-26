"use client";

import Link from "next/link";
import { AVATAR_LOOKS, GENDERS } from "@/shared/avatar";
import { Bullets, Key, Section } from "./guide-shared";

export function GuideAccessSection() {
  return (
    <Section id="access" eyebrow="Sign-in and guest access" title="One staff login; a separate visitor pass">
      <Bullets
        items={[
          <>
            <Key>Staff sign-in.</Key> The workspace uses one shared login with enterprise name, username and password. The account is linked to the active owner-CEO; scrypt password hashes and revocable opaque sessions are checked server-side for staff pages, actions and APIs. The account page can change the workspace label and password. This session authenticates workspace access but does not distinguish individual people.
          </>,
          <>
            <Key>Development demo mode.</Key> Set <code className="font-mono text-[12px]">AUTH_DISABLED=1</code> only outside production to run the staff UI without a cookie. A persistent banner identifies the unauthenticated mode; no fake user, session or CEO identity is created. Role and CEO gates are advisory, and clean start, audit/telemetry retention, body-capture enablement and retention-policy changes are refused. Do not use demo mode with real or private data.
          </>,
          <>
            <Key>First use.</Key> Before the first workspace login is created, set <code className="font-mono text-[12px]">WORKSPACE_INITIAL_PASSWORD</code> server-side (12–1024 characters; 32+ random characters recommended). It is used only for the initial operator account and never logged; the account requires a password change at first sign-in. Remove the environment value after provisioning. Because the credential is shared, it identifies workspace access, not a distinct human.
          </>,
          <>
            <Key>Operator source.</Key> Retention and other destructive actions resolve the owner-CEO linked to <code className="font-mono text-[12px]">auth_users.is_operator</code>; a meeting instead resolves the current acting view&apos;s bot, with that owner-CEO as the labelled fallback. The former <code className="font-mono text-[12px]">assistant_settings.operator_identity</code> value is checked only during the one-time transition and cannot authorize actions; there is no operator picker in the CEO console.
          </>,
          <>
            <Key>Guest gateway.</Key> <code className="font-mono text-[12px]">/tour</code> redirects guests to <code className="font-mono text-[12px]">/tour/gate</code>, where they enter the same name and gender recorded by the guard and the six-character pass. Wrong identity, gender, code, expiry and checkout all receive the same refusal. A bounded per-IP limiter reduces guessing.
          </>,
          <>
            <Key>Restricted tour.</Key> A successful pass creates a separate short-lived guest grant, not a staff session. The tour receives only its roster, saved floor plan and room descriptions — no model assignments, personas, skills, projects, finances, contexts, chats or staff actions. The guide says “Mr.” or “Mrs.” from stored gender, with no honorific for neutral.
          </>,
          <>
            <Key>Production signing.</Key> Set <code className="font-mono text-[12px]">GUEST_GRANT_SECRET</code> to at least 32 random characters. Without a stable secret, production guest grants are refused; the development fallback is process-local.
          </>,
        ]}
      />
    </Section>
  );
}

export function GuideEmployeeSection() {
  return (
    <Section id="employee" eyebrow="Optional, off by default" title="Employee view — a human at the desk">
      <p>
        <code className="font-mono text-[12px]">EMPLOYEE_VIEW_ENABLED=1</code> switches on the employee door at{" "}
        <code className="font-mono text-[12px]">/employee</code>. It is a separate principal from staff auth: employees never see staff pages, and the owner-CEO registers them from each bot&apos;s <em>Employee access</em> card on the agents console.
      </p>
      <Bullets
        items={[
          <>
            <Key>One human ↔ one bot.</Key> Registration (owner-CEO only, fail closed otherwise) mints a uuid-v4 employee ID and a one-time password shown exactly once; the row stores scrypt hashes only. A bot bound to an active employee cannot be removed from the roster until the employee is deactivated.
          </>,
          <>
            <Key>Forced first change.</Key> First sign-in with the one-time password lands on <code className="font-mono text-[12px]">/employee/&lt;employeeId&gt;/password</code> and sets a permanent password (12+ characters). Until then the workstation and chat refuse.
          </>,
          <>
            <Key>The workstation.</Key> <code className="font-mono text-[12px]">/employee/&lt;employeeId&gt;/workstation</code> is a 3D view of the office — the employee&apos;s avatar at their desk beside their assistant bot — plus a plain-text chat to that bot and a read-only block of the pair&apos;s own open tasks (title, status, points and project code, capped at 10). The chat can be typed or spoken (see <a href="#chat" className="font-semibold text-mint-800 hover:underline">Chat</a>); a “voice active” pill shows over the 3D view during a voice turn. No tools, no deep links, no staff routes; <code className="font-mono text-[12px]">[[markers]]</code> are stripped. The employee can walk the floor (W/A/S/D or the on-screen controls, drag to look, first- or third-person) and their assistant accompanies them.
          </>,
          <>
            <Key>Smart workstation.</Key> <code className="font-mono text-[12px]">/smart-workstation</code> uses the same employee credentials, cookie and forced-password-change path, but renders an independent private 3D room instead of the shared office scene. The default 5 m × 5 m room has a large desktop, the signed-in employee as a voxel human, their same RIMORA orchestrator bot, and three animated voxel-fairy avatars. Room size (5–8 m), fairy count (1–6), palette, furniture layout and screen content are account-scoped preferences. The linked `/smart-workstation/floorplan` editor is private to this employee and shows a live 3D preview alongside the 2D plan (with a full-screen 3D switch); every room item can be dragged directly in the 2D plan, with bounded X/Y/Z placement, matching Y/facing rotation between views, a 0–360° floor-facing rotation control for every item, and X/Y/Z degree rotation fields in the inspector. Each monitor/TV stores distinct passive HTML, an isolated HTTP(S) URL, or Mermaid content; HTML is script-free with safe inline CSS/SVG, URL pages use an opaque-origin sandbox, and Mermaid SVG scales to its display. Existing quarter-turn rotations and shared screen content are converted during preference loading. Fairy avatars are local visuals and do not assert that Agent Swarm workers are live. This page never publishes or polls the shared-office presence endpoint. It also shows the signed-in employee&apos;s RIMORA task and bot-inbox snapshots and saves monitor visibility/priority preferences by employee account. Agent Swarm can be configured through the server-side `AGENT_SWARM_API_URL`/`AGENT_SWARM_API_KEY` boundary; a department manager may link existing runtime agents, set their harness/model, and revoke mappings. Task dispatch is disabled by default and requires an operator to verify the isolated runtime&apos;s read-only worker policy before setting `AGENT_SWARM_ADVISORY_DISPATCH_ENABLED=1` (the flag is an attestation, not enforcement). Employee-to-agent mapping is restricted to matching active department records. Worker containers must be provisioned in the isolated runtime first. If Agent Swarm is unavailable or dispatch is disabled, managers can use a RIMORA-local manual handoff queue for active same-department employees; employees acknowledge and complete those handoffs in their workstation. The local queue never runs AI tasks or automatically replays work to Agent Swarm. Gmail and Jira MCP still show setup-required states because their read-only source adapters are not implemented. No demo content is shown as live; Mailpit remains a local SMTP test fixture only.
          </>,
          <>
            <Key>One shared floor.</Key> While signed in, the employee&apos;s avatar and their bot appear live in everyone&apos;s office view — staff on the main console (which lists employees on the floor) and other signed-in employees — moving in sync MMORPG-style. Everyone in the workspace shares the same space; closing the tab withdraws the avatar within seconds (heartbeats expire after ~15s).
          </>,
          <>
            <Key>Sign-in hygiene.</Key> Workspace ID (<code className="font-mono text-[12px]">RWS-XXXXXXXX</code>, non-secret, shown on <code className="font-mono text-[12px]">/account</code>) + employee ID + password; identical refusal for any mismatch, per-IP limit, opaque <code className="font-mono text-[12px]">rimora-employee-session</code> cookie re-read from the database on every request, URL ⇔ principal match enforced, TTL via <code className="font-mono text-[12px]">EMPLOYEE_SESSION_TTL_DAYS</code> (1–30, default 7). Deactivation or a password reset revokes every live session atomically; both append to the append-only employee account event log.
          </>,
          <>
            <Key>Off means off.</Key> With the flag unset or anything other than <code className="font-mono text-[12px]">1</code>, <code className="font-mono text-[12px]">/employee</code> and <code className="font-mono text-[12px]">/smart-workstation</code> render a disabled notice, the APIs refuse, and no employee session is honoured.
          </>,
        ]}
      />
    </Section>
  );
}

export function GuideAgentsSection() {
  return (
    <Section id="agents" eyebrow="CEO console" title="Agents, models, hours and settings">
      <p>
        <Link href="/agents" className="font-semibold text-mint-800 hover:underline">
          /agents
        </Link>{" "}
        is the owner&apos;s control room. Every change is written through a validated server action in{" "}
        <code className="font-mono text-[12px]">src/features/&lt;context&gt;/server/actions.ts</code>.
      </p>
      <Bullets
        items={[
          <>
            <Key>Roster editor.</Key> Name, title, tier, rank, department, home room and desk, model, persona,
            shift and break times, overtime, lunch venue, breakfast and smoking preferences, and the bot&apos;s skills. In Appearance, choose a gender ({Object.values(GENDERS).join(" / ")}), any voxel look ({AVATAR_LOOKS.map((l) => l.label).join(", ")}; Automatic follows the bot ID), Shirt, Hair and Tie colours (persisted in SQLite; active dress-code calendar rules override Shirt), or upload a session-only custom <code className="font-mono text-[12px]">.glb</code> model per bot (scaled to 1.6 m with clip matching for Idle, Walk, Talk and Typing). Save updates the office, floor plan, tour and portraits; the server refuses unknown gender, look or hex colour values.
          </>,
          <>
            <Key>Model catalogue.</Key> Each model records a label, a provider (OpenAI, Anthropic, Google Gemini, OpenCode Go, OpenCode Pay-as-you-go), a
            model id and a note. A bot answers through its model when that model&apos;s API key exists on the server, and through
            the local assistant otherwise. Every catalogue row carries its own delete control (the bin at the end of the
            row), which opens a confirmation at the top of the row: a model can be deleted once no active bot uses it (soft-retired bots do not block removal), and only
            after you type its name. While it is assigned the catalogue refuses and names the bots that use it, each
            linking straight to its editor, because removing it would silently change how those bots answer.
          </>,
          <>
            <Key>Request shaping.</Key> Per model you can choose a numeric API-key slot (primary or alternate), add
            custom request headers and override the User-Agent. Slot availability is shown without exposing environment-variable
            names or key values. Headers support a fixed value, a prefix with a fresh token per request, or a prefix with the
            conversation session id.
          </>,
          <>
            <Key>Organisations, floors and workstations.</Key> Group departments into organisations with a planned bot headcount,
            and edit the office layout — rooms, doorways, walls, furniture and how many workstations each room has — on
            its own page with a live 3D preview. The seating plan below it lists the rooms that have workstations and
            their live capacity.
          </>,
          <>
            <Key>Master prompt.</Key> The shared instruction block for every model-backed bot. The code default lives in{" "}
            <code className="font-mono text-[12px]">src/lib/assistant.ts</code> and is documented in{" "}
            <code className="font-mono text-[12px]">docs/MASTER_PROMPT.md</code>.
          </>,
          <>
            <Key>Standing directive.</Key> Each bot carries one bounded preference (800 characters) saved in assistant
            settings — tone, scope, format for every conversation with it. It sits under the persona and above nothing:
            a conversation steer wins where they differ, and neither can rewrite identity or safety. Clear it and the next
            reply changes.
          </>,
          <>
            <Key>Enterprise lifecycle.</Key> In normal mode, the server requires the active owner-CEO — the bot whose database row is both `isOwner` and CEO rank — to start Day Zero with either “Clean projects, keep team” or “Clean enterprise, CEO + front-of-house only”; a CEO-ranked non-owner does not qualify. The server validates the current owner-CEO, scope and typed CLEAN START confirmation, then rechecks the owner-CEO inside the transaction. This is a workspace business rule, not proof of which human is using the shared login. Clean-start actions are unavailable in unauthenticated demo mode. Projects and chats are archived, notifications dismissed, visitors checked out, and prior audit trails retention-marked rather than deleted. The enterprise_reset and retention-run entries retain the CEO name snapshot. Clean-enterprise scope soft-retires non-owner, non-front-of-house staff, preserving FK-backed history; models, skills and office workstation slots remain. No inbox notification is sent.
          </>,
          <>
            <Key>Clean-mode seed gate.</Key> Demo bots, starter context, synthetic sprint history, budgets and forecast rows are not backfilled after Day Zero. Skill definitions and the seven-phase project lifecycle still initialize for newly created projects. The dashboard links the CEO to lifecycle controls when the clean portfolio is empty.
          </>,
          <>
            <Key>Acting account.</Key> In normal mode, audit retention uses the server-resolved owner-CEO linked to the authenticated shared login, and a meeting is convened by the bot the acting view speaks as (CTO view: the sitting CTO; IT Management view: the manager), falling back to that owner-CEO when the view has no bot. Rank and ownership come from current database rows; the former operator setting is transitional data only, not an editable identity selector. The shared login does not identify an individual human, and unauthenticated demo mode has no acting view, so the owner-CEO convenes there.
          </>,
          <>
            <Key>Project policy.</Key> The projects-per-bot limit (1–20, default 5) that staffing is checked against.
          </>,
        ]}
      />
    </Section>
  );
}
