"use client";

import { Bullets, Key, Section } from "./guide-shared";

export function GuideInboxSection() {
  return (
    <Section id="inbox" eyebrow="Notifications" title="The inbox: what the company told this bot">
      <p>
        Every bot has an inbox at <code className="font-mono text-[12px]">/notifications</code>, and the navigation
        shows its unread count. A notification is never written by a page load or by hand: it is written by a server
        action or route handler at the moment a real event happens, and the row records the bot, the category, a
        bounded title and body, a link back to the record that caused it and the event that produced it.
      </p>
      <Bullets
        items={[
          <>
            <Key>Status request</Key> — the CTO asked a manager to refresh an SDLC status. Only the addressed bot is
            notified.
          </>,
          <>
            <Key>Blocked task</Key> — a task is moved to blocked. The project lead, the team and the lead&apos;s
            management chain up to the General Manager hear about it.
          </>,
          <>
            <Key>Sprint closed, or a missed commitment</Key> — closing a sprint notifies the same group; if the sprint
            delivered less than it committed, a second, separate over-run notice is written.
          </>,
          <>
            <Key>Gate closed</Key> — a completed SDLC phase notifies the delivery group and names the phase that just
            started.
          </>,
          <>
            <Key>Urgent meeting</Key> — a <code className="font-mono text-[12px]">summon</code> notifies the invitees who
            were actually summoned.
          </>,
          <>
            <Key>Context published</Key> — a new context document notifies every bot whose rank may read it, using the
            same audience rule as Context management.
          </>,
        ]}
      />
      <p>
        Recipients are computed by <code className="font-mono text-[12px]">src/features/notifications/infrastructure/recipients.ts</code> from the
        hierarchy and rank rules the rest of the app already uses — the inbox keeps no second copy of them. Writes go
        through <code className="font-mono text-[12px]">emit()</code> in <code className="font-mono text-[12px]">src/features/notifications/infrastructure/events.ts</code>,
        which dedupes on <code className="font-mono text-[12px]">(agent, dedupe key)</code> and inserts in batches, so
        retrying an action cannot duplicate a notification.
      </p>
      <p>
        Outbound webhook delivery uses a durable recipient/event reservation with bounded retries and a recovery lease
        for interrupted workers. Provider secrets and response bodies are redacted from failure records. Sign-in and
        protected chat/MCP quotas use shared-process durable counters; sign-in failures close access when that store is
        unavailable. Staff and employee sessions also reject a changed user-agent when a binding is recorded, and
        complete captured AI bodies are hash-checked before they are shown or reconciled.
      </p>
      <p className="rounded-xl bg-mint-50 px-3 py-2 text-[12px] text-mint-800">
        <Key>Read state lives on the row.</Key> Each notification carries <code className="font-mono text-[11px]">read_at</code> and{" "}
        <code className="font-mono text-[11px]">dismissed_at</code> for the bot it belongs to, so there is no separate
        reads table to fall out of sync. Marking all read is bounded server-side (200 rows per call) and reports how
        many rows changed.
      </p>
      <Bullets
        items={[
          <>
            <Key>Filters</Key> — open, unread, read and dismissed, each counting only this bot&apos;s rows. The bot whose
            inbox is open is a simulated view stored in the <code className="font-mono text-[12px]">rimora-inbox-bot</code>{" "}
            cookie, like the project board&apos;s role switch.
          </>,
          <>
            <Key>One additive change per new event type.</Key> Add a helper to{" "}
            <code className="font-mono text-[12px]">src/features/notifications/infrastructure/events.ts</code>, call it where the event is already being
            written, and add the category to <code className="font-mono text-[12px]">NOTIFICATION_CATEGORIES</code>. No
            table, page or recipient rule changes.
          </>,
        ]}
      />
    </Section>
  );
}

export function GuideAuditSection() {
  return (
    <Section id="audit" eyebrow="Audit log" title="One list over append-only trails">
      <p>
        <code className="font-mono text-[12px]">/audit</code> normalises the project, status-request, stand-up, meeting, context, finance and revenue trails, plus verification evidence, remote approvals/execution, retention runs and enterprise-reset records. It filters by project, actor, trail, archived state and date range, paginates at 25 rows and exports exactly the current filter to CSV. Retention runs are themselves visible, so the log audits its own archiving.
      </p>
      <Bullets
        items={[
          <>
            <Key>Server-generated CSV.</Key> The export route calls the same query builder as the page
            (<code className="font-mono text-[12px]">getAuditEntries</code> in{" "}
            <code className="font-mono text-[12px]">src/features/audit/infrastructure/audit.ts</code>) and streams the rows with a dated filename; the
            filter — including archived state — can never drift from what the page shows.
          </>,
          <>
            <Key>Actors and links are resolved.</Key> A row names the bot that acted (or the trail&apos;s label when the
            record has no actor) and links back to the record that produced it.
          </>,
          <>
            <Key>Honest bounds.</Key> Each trail is read newest-first up to 1,000 rows before filtering, and a single
            archive run hides at most 5,000 rows per trail. Both caps are printed on the page rather than hidden, and
            context documents are not versioned, so their row reports the last save instead of every edit.
          </>,
        ]}
      />

      <h3 className="pt-1 font-display text-[15px] font-bold">The actor drill-down</h3>
      <p>
        Every actor name in the list is a link to <code className="font-mono text-[12px]">/audit/actor/&lt;key&gt;</code>: one
        bot&apos;s total entries, per-trail breakdown, first and last recorded action, the projects they touched, and their
        timeline. It reads the same normalised trail with the same per-source cap, so a drill-down total can never disagree
        with the list, and its own trail, date and archived filters are carried in the URL — the export link uses exactly
        those filters.
      </p>
      <Bullets
        items={[
          <>
            <Key>Identity is a key, not a name.</Key> Rows where the trail stores an actor id use{" "}
            <code className="font-mono text-[12px]">id-7</code>; rows with no actor id (system work, or a trail that never
            credited a bot) use <code className="font-mono text-[12px]">name-&lt;recorded name&gt;</code>. Two bots that
            share a name therefore keep separate pages, and the page names the other bot rather than merging it in.
          </>,
          <>
            <Key>The name is recorded, not recomputed.</Key> Each trail snapshots the actor&apos;s name when the row is
            written, so renaming or removing a bot does not rewrite history. Rows written before the snapshot existed
            resolve their name from the current roster, and the page says so.
          </>,
          <>
            <Key>Removing a bot keeps its trail.</Key> Deletion freezes the bot&apos;s name onto any of its rows that still
            lacked one, then nulls the id; the history stays readable under the name key.
          </>,
        ]}
      />

      <h3 className="pt-1 font-display text-[15px] font-bold">Retention: archive, never delete</h3>
      <p>
        One window — 30, 90, 180 or 365 days, or <em>keep everything</em> — is stored in{" "}
        <code className="font-mono text-[12px]">assistant_settings.audit_retention</code> and applied by the panel at the
        bottom of the page. It reports, per trail, how many rows sit inside and outside the window, how many are already
        archived, and the oldest and newest record. Rows are aged by{" "}
        <em>the timestamp printed on them</em>, so a reader can verify the cutoff by eye.
      </p>
      <Bullets
        items={[
          <>
            <Key>Archiving hides; it never deletes.</Key> A run inserts one <code className="font-mono text-[12px]">audit_runs</code>{" "}
            row and one <code className="font-mono text-[12px]">audit_archive_marks</code> row per hidden record. The trail
            row itself is untouched, still counted in the panel, and still readable through the{" "}
            <em>Archived only</em> filter.
          </>,
          <>
            <Key>The run is part of the log.</Key> Every run appears as a row in the Retention trail with its window,
            cutoff, row count and the bot that authorised it. An empty run is recorded too, so &ldquo;nothing was
            outside the window&rdquo; is a fact rather than a missing entry.
          </>,
          <>
            <Key>Who may archive.</Key> In normal mode, `saveAuditRetention` accepts only a bounded window and `archiveAuditRows` takes no actor argument; both require a revocable staff session and resolve the active owner-CEO linked to <code className="font-mono text-[12px]">auth_users.is_operator</code>. This is a workspace business rule on one shared login, not per-human identity. Both operations refuse in unauthenticated demo mode.
          </>,
          <>
            <Key>One-way.</Key> There is deliberately no un-archive action: a hidden row was never destroyed, so the
            archived filter is the recovery path.
          </>,
          <>
            <Key>Details that matter.</Key> A status request produces two entries (opened, answered) and one mark, so
            archiving it hides both. A context document is aged by its last save, since documents are not versioned.
          </>,
        ]}
      />
    </Section>
  );
}
