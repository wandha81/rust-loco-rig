"use client";

import { Bullets, Key, Section } from "./guide-shared";

export function GuideToolsSection() {
  return (
    <Section id="tools" eyebrow="Controlled tools" title="The tool harness, approvals and the container">
      <p>
        A bot can be given bounded capabilities from one frozen, code-owned registry of 89 tools across 10 capabilities:
        files inside one dedicated <code className="font-mono text-[12px]">/toolspace</code> directory (10), project, task
        and phase operations against this app&apos;s own database (6), a hardened CLI runner (1), guarded HTTP browse and
        request (2), media chart and image rendering (2), CTO plan delegation (1), the RIMORA Workspace API (35), GitHub
        MCP (12), Jira MCP (10) and Google Drive MCP (9). The same surface is reachable remotely through five bearer-gated MCP endpoints —{" "}
        <code className="font-mono text-[12px]">/api/mcp</code>,{" "}
        <code className="font-mono text-[12px]">/api/mcp/rimora</code>,{" "}
        <code className="font-mono text-[12px]">/api/mcp/github</code>,{" "}
        <code className="font-mono text-[12px]">/api/mcp/jira</code> and{" "}
        <code className="font-mono text-[12px]">/api/mcp/google_drive</code> — plus local stdio via{" "}
        <code className="font-mono text-[12px]">npm run mcp:stdio</code>, all entering the one orchestrator. Every tool
        declares its risk, approval mode, timeout and result cap; writes still stop at a human. There is no shell, no
        arbitrary SQL, no external database, no recursive delete and no runtime tool registration — the registry is code,
        and adding a capability is a code review.
      </p>
      <Bullets
        items={[
          <>
            <Key>Native calls only.</Key> Each provider&apos;s own tool-call envelope is translated into one internal shape:
            OpenAI and OpenCode <code className="font-mono text-[12px]">tool_calls</code>, Anthropic{" "}
            <code className="font-mono text-[12px]">tool_use</code>, Google{" "}
            <code className="font-mono text-[12px]">functionCall</code>. Assistant prose is never parsed as a call, so a
            reply that merely describes a call runs nothing. Malformed arguments become a refused call with a short reason.
          </>,
          <>
            <Key>Reads run, writes wait.</Key> A read executes inside the same turn and its bounded result is sent back to
            the model, which then answers in words. Every write is stored as{" "}
            <code className="font-mono text-[12px]">awaiting_approval</code> instead: the bot says a request is pending and
            nothing touches the file or the database.
          </>,
          <>
            <Key>One human click can also run a tool.</Key> The owner-CEO&apos;s bot card in the office carries a{" "}
            <em>Tools</em> dropdown beside <em>Chat with …</em>. Choosing a tool runs it immediately — the approval
            queue is skipped because the operator is the one who chose it — and the result is handed to that bot&apos;s
            own model, so the panel shows an AI answer about a tool that really ran. It is the same orchestrator, not a
            second executor: the tool must be registered, its arguments are re-validated, the capability flags still
            gate it, the tool&apos;s own authorization predicate still runs, and every run is a durable request with an
            event trail that names the console. Only the owner-CEO is served the list or allowed to run a tool — any
            other bot is refused by the server — and the browser sees only the bounded result, never an argument hash,
            a bearer or a raw provider error.
          </>,
          <>
            <Key>Hard budgets.</Key> At most 10 provider rounds and 10 tool calls per message, 50,000 bytes per result and a
            per-tool timeout. Exceeding one ends the turn with a readable sentence — the loop never retries on its own.
          </>,
          <>
            <Key>The identity is always the server&apos;s.</Key> The requesting bot comes from the row the chat route
            loaded. Nothing the model sends can name a different bot, a source, a session or an idempotency key. Tools are
            advertised only when <code className="font-mono text-[12px]">TOOL_HARNESS_ENABLED=1</code> and{" "}
            <code className="font-mono text-[12px]">AI_TOOL_CALLS_ENABLED=1</code>, and only for a capability whose own
            flag is on. All four flags default off.
          </>,
          <>
            <Key>The approval link is a notification, not a capability.</Key> A pending write is mailed to the configured
            approvers with a 24-hour signed bearer. Opening the link only shows the request — a mail scanner or a prefetch
            cannot approve anything. The decision is a CSRF-protected <code className="font-mono text-[12px]">POST</code>{" "}
            from a signed-in staff session, and demo mode is refused: approving a mutation is not a harmless edit.
          </>,
          <>
            <Key>Telegram decides the same request.</Key> A pending write can also be delivered to the numeric Telegram
            users in <code className="font-mono text-[12px]">TOOL_APPROVER_TELEGRAM_IDS</code> as one message with two
            buttons. Telegram is a second <em>notice and decision surface</em>, never a second executor: the decision flows
            into the same request, policy, state machine, audit event and orchestrator. The button carries only an opaque
            reference — never a secret, never the arguments — and only its hash is stored. A username, display name or chat
            title is never identity: the numeric Telegram user id must be in the mapping, and the press must come from that
            same private chat. Every other press, including an unknown or altered reference, an expired window, a changed
            payload or a disabled flag, is refused with a generic reply that leaks nothing.
          </>,
          <>
            <Key>At most once, across channels.</Key> Each Telegram update id is claimed in the database before it is
            processed, so a duplicate delivery, a replayed press or a race between Telegram and the in-console or email
            decision collapses to a single terminal state and at most one dispatch. The claim is released if processing
            fails, so Telegram can retry safely; claims are pruned after seven days and are never deleted while pending.
          </>,
          <>
            <Key>Checked again at the moment of truth.</Key> The request&apos;s stored argument hash, the tool
            registration and the current policy are re-read immediately before execution, and the state transition is
            compare-and-set, so a replay is refused and the tool runs at most once. A forged, replayed, expired,
            wrong-recipient or changed-payload link fails closed with its own reason; an expired window is recorded as{" "}
            <code className="font-mono text-[12px]">expired</code>, not ignored.
          </>,
          <>
            <Key>Nothing sensitive is written down.</Key> Only the hash of each bearer is stored. The review page shows the
            tool, version, requester, window and the argument <em>field names</em> — never the values. Decision events
            carry a bounded summary and the argument hash, never a bearer, a file body or a database row. SMTP failures are
            redacted and never change an approval&apos;s state.
          </>,
          <>
            <Key>Legacy external compatibility is separate.</Key> The older email, Telegram, Discord and
            WhatsApp approval/execution routes stay off unless <code className="font-mono text-[12px]">LEGACY_REMOTE_APPROVALS_ENABLED=true</code>.
            They use opaque callback references, channel/actor binding and durable provider-event replay claims. Email
            opens are review-only; confirmation requires a staff session and CSRF. Approved remote jobs run through a
            server-created service principal with one atomic claim, a lease and an append-only execution trail.
          </>,
          <>
            <Key>The container is a packaging boundary.</Key> The image runs as the non-root{" "}
            <code className="font-mono text-[12px]">rimora</code> user with <code className="font-mono text-[12px]">no-new-privileges</code>,
            all capabilities dropped and a read-only root filesystem. The database lives in its own{" "}
            <code className="font-mono text-[12px]">/data</code> volume, separate from{" "}
            <code className="font-mono text-[12px]">/toolspace</code>; no Docker socket is mounted, only port 3000 is
            published, and every secret is supplied at runtime. Mailpit is a development-only SMTP sink behind a Compose
            profile; production uses an operator-provided relay.
          </>,
        ]}
      />
      <p>
        Still deliberately open: arguments for a pending approval are stored as bounded JSON without at-rest encryption,
        so do not enable file writes over sensitive content until storage protection is decided. Approval identity is the
        single shared owner-operator account plus <code className="font-mono text-[12px]">TOOL_APPROVER_EMAILS</code> and
        the numeric ids in <code className="font-mono text-[12px]">TOOL_APPROVER_TELEGRAM_IDS</code>, not a per-human
        registry. Telegram approvals are off until <code className="font-mono text-[12px]">TELEGRAM_ENABLED=1</code>, a
        32+ character <code className="font-mono text-[12px]">TELEGRAM_WEBHOOK_SECRET</code> and a non-empty mapping are
        all present.
      </p>
    </Section>
  );
}
