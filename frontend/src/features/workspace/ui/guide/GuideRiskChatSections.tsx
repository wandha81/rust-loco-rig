"use client";

import Link from "next/link";
import { Bullets, Key, Section } from "./guide-shared";

export function GuideRiskSection() {
  return (
    <Section id="risk" eyebrow="Projection" title="Delivery risk projection, and how to reproduce it by hand">
      <p>
        <code className="font-mono text-[12px]">src/lib/risk.ts</code> projects each project&apos;s delivery from its own
        recorded sprint history. It is pure and deterministic: the same records and the same day always give the same
        answer. It appears on <Link href="/management" className="font-semibold text-mint-800 hover:underline">/management</Link>{" "}
        and in the project detail, always labelled a projection, always with the inputs and weights next to the number,
        and always as a <em>window</em> — never a single date.
      </p>
      <Bullets
        items={[
          <>
            <Key>1 · Velocity.</Key> Mean completed points of the last three closed sprints (fewer if that is all there is).
            A sprint counts when <code className="font-mono text-[12px]">status = closed</code> and its commitment was above
            zero.
          </>,
          <>
            <Key>2 · Sprints to finish.</Key> Open points (tasks not done) ÷ velocity = P50. The same division by velocity ×
            0.75 = P80, i.e. a 25% slowdown against the record.
          </>,
          <>
            <Key>3 · The window.</Key> <code className="font-mono text-[12px]">today + ceil(sprints × 14 days)</code> for each
            figure, so the projection is a date range. If rounding collapses the two ends into one day, the end moves a day
            later — a projection is never shown as a single date.
          </>,
          <>
            <Key>4 · Four signals, each 0–100.</Key> Pace: 50 points per sprint the P50 finish sits past the due date.
            Commitment: 100 × missed ÷ sprints used. Blocked: 25 per blocked task, capped at 100. Gate: days in the current
            SDLC phase ÷ 30 × 100.
          </>,
          <>
            <Key>5 · Score and band.</Key>{" "}
            <code className="font-mono text-[12px]">0.35·pace + 0.25·commitment + 0.20·blocked + 0.20·gate</code>, rounded.
            Bands: ≥75 critical, ≥50 high, ≥25 moderate, else low. The panel shows each factor&apos;s input, score, weight and
            contribution so the sum can be checked by hand.
          </>,
          <>
            <Key>6 · Confidence.</Key>{" "}
            <code className="font-mono text-[12px]">min(60, 20 × closed sprints used) + 10 × signals available</code>, capped
            at 40 when only one sprint is on record — thin data reads as thin confidence, not as certainty.
          </>,
          <>
            <Key>Insufficient record.</Key> A project with no closed sprint, or a velocity of zero, reports “insufficient
            record” and projects nothing at all. Sprints close when a stand-up is recorded in a later sprint than the one on
            record.
          </>,
          <>
            <Key>Never a recorded fact.</Key> A projection is computed, not stored: it is styled differently from health and
            always carries its method. The inbox has one additive event, <em>Delivery risk</em>, which fires only when a
            project&apos;s band worsens into high or critical, and never twice for the same project, sprint and band.
          </>,
          <>
            <Key>A model may narrate, never invent.</Key> The chat grounding injects the projection exactly as computed and the
            system prompt forbids a model from producing its own risk score, finish date or confidence. The money forecast on{" "}
            <Link href="/finance" className="font-semibold text-mint-800 hover:underline">/finance</Link> is a separate module —
            neither projection reads the other&apos;s records and they share no code.
          </>,
        ]}
      />
    </Section>
  );
}

export function GuideChatSection() {
  return (
    <Section id="chat" eyebrow="Feature" title="Chat: durable conversations, steering and precedence">
      <Bullets
        items={[
          <>
            <Key>Conversations are durable.</Key> Every chat is a session row (bot, owner, title, steer, archive state) over
            the messages it already stored. The list lives on <code className="font-mono text-[12px]">/chats</code> and in a
            switcher at the top of the chat panel, showing the bot, the title, the last activity and the message count. A
            reload resumes the conversation this browser was last in; a link can name one outright
            (<code className="font-mono text-[12px]">/?panel=chat&amp;agent=5&amp;chat=&lt;key&gt;</code>).
          </>,
          <>
            <Key>Archive, never delete.</Key> Archiving takes a conversation out of the active list and makes it read-only; the
            row and every message stay, and Restore brings it back. Titles are yours: a new conversation is named after the
            first thing you asked, and you can rename it from the panel or the list.
          </>,
          <>
            <Key>Older threads were adopted.</Key> The single thread written before sessions existed keeps its key and is
            registered as a titled conversation the first time it is opened, so nothing was lost or forked.
          </>,
          <>
            <Key>Two bounded steering layers.</Key> A <em>conversation steer</em> (&quot;how this conversation should go&quot;,
            600 characters, saved on the conversation) and a <em>bot standing directive</em> (800 characters, saved in
            assistant settings per bot and edited in the agents console). Both are trimmed, length-checked and validated on
            the server; text that tries to rewrite the bot&apos;s instructions, identity, guardrails or prompt is refused rather
            than stored.
          </>,
          <>
            <Key>Precedence, top wins.</Key> master prompt → bot persona → bot standing directive → conversation steer →
            skills, context and workspace records. The last two layers are the only editable ones, they are data rather than
            instructions, and where a steer and a directive disagree the steer wins because it sits closest to the moment.
            The blocks are wrapped in quotes with that rule stated inside them, so a steer can shape tone, scope and format
            but can never change who the bot is or what it is allowed to do.
          </>,
          <>
            <Key>Clearing takes effect immediately.</Key> The chat endpoint reads the steer from the conversation row on every
            message and the directive from settings on every message, so clearing either one changes the very next reply —
            nothing is cached in the browser.
          </>,
          <>
            <Key>Memory and compaction.</Key> Older turns are rolled into a small deterministic note (no extra model call),
            scoped to the conversation and bot, capped at 1,200 characters, so a long conversation keeps fitting the prompt
            budget. The latest eight messages are eligible and the request is bounded to 6,000 characters.
          </>,
          <>
            <Key>Talk and listen.</Key> Both chats — this one and the employee&apos;s workstation chat — have a mic beside the message box and a <em>Listen</em> button under every reply. They use the browser&apos;s Web Speech API: audio never reaches this server, and a spoken message becomes an ordinary chat message with the same 2,000-character cap, rate limit and access checks. Tap the mic and speak; your words appear in the box as you talk. After a silence, <em>Confirm before send</em> (default on) reads back “You said: … Send?” — answer by voice (yes/ya/iya or no/tidak/enggak) or tap a button. You can edit the text first: what the box shows is what is sent. An unclear answer is asked once more, then waits for a tap. <em>Speak replies</em> (default on) reads the answer to a spoken message aloud, up to about 600 characters; <em>Listen</em> reads any reply in full, with an English or Indonesian voice to match its words. Esc stops listening or reading and keeps what you said in the box; “No, discard” removes it. The voice settings beside the mic hold both switches and the language (Auto follows the browser, or English / Bahasa Indonesia); they are saved per browser and shared by both chats. Voice input needs Chrome or Edge over HTTPS or localhost; in Firefox the mic is disabled with an explanation, and Listen still works. The browser vendor processes the audio — accepted knowingly.
          </>,
          <>
            <Key>Rate limits and fallback.</Key> 20 messages per minute per conversation; a message is capped at 2,000
            characters. No key, no model or a provider failure never breaks the chat: the local assistant answers from
            records and the reply is labelled, with a notice explaining why.
          </>,
          <>
            <Key>Injection stays data.</Key> Agendas, visitor names, steers and directives are passed as data, never as a second
            system message, and never as something that can override identity or safety.
          </>,
          <>
            <Key>Buttons and links are derived, not executed.</Key> A reply may offer up to three page buttons, but only paths
            in the code-owned catalogue in <code className="font-mono text-[12px]">src/features/chat/domain/actions.ts</code> become
            clickable, using labels from that catalogue. Unknown markers stay visible as text, and a button only opens a
            page — it never runs a tool, approval or write. Bare http(s) URLs become links that open in a new tab with
            <code className="font-mono text-[12px]"> noopener noreferrer nofollow</code>; unsafe schemes and URLs with
            embedded credentials stay text. The reply is stored verbatim, so old conversations are unchanged. The
            helpfulness votes and click counters under a reply are sent in the background to <code className="font-mono text-[12px]">POST /api/chat/feedback</code>.
          </>,
          <>
            <Key>Record links are verified on the server.</Key> A manager-or-above, non-front-of-house bot may name
            <code className="font-mono text-[12px]"> [[open:project:&lt;CODE&gt;]]</code> for an active project; a conversation chip
            (<code className="font-mono text-[12px]">[[open:chat:&lt;session key&gt;]]</code>) is offered only for this bot and owner and
            never for an archived thread. Live project rows and the owner&apos;s session list are resolved at request time,
            so a missing, archived or foreign record stays plain text and a reload renders the same chips. The verified map
            travels on the message DTO — the browser cannot supply its own authority. A labelled
            <code className="font-mono text-[12px]"> [label](https://…)</code> form is the one supported Markdown link; all other
            markup stays inert.
          </>,
          <>
            <Key>Feedback is a bounded validation signal.</Key> Votes and chip/link clicks append one row each to
            <code className="font-mono text-[12px]"> chat_feedback </code>, keyed to the server-resolved bot, owner and
            message. A forged session or message is refused; a click stores only a pathname (internal) or hostname
            (external), never a full URL, query, token or record id. The owner-CEO alone sees the aggregate on
            <code className="font-mono text-[12px]"> /chats </code>: latest votes, helpfulness rate and top targets.
            Events older than 180 days can be archived in chunks by the owner-CEO, leaving their rows with an archive
            timestamp; nothing is deleted. This is neither an audit trail nor AI-call telemetry, and the shared staff
            login does not identify an individual person.
          </>,
          <>
            <Key>Decision buttons reuse the one harness executor.</Key> For the authenticated owner-CEO, a reply may
            name one live tool request with
            <code className="font-mono text-[12px]"> [[decide:&lt;request id&gt;:approved|rejected]] </code>. The server
            resolves that exact id from the pending-request rows for this bot and owner; a forged, expired or second
            marker stays visible as text. The first press only opens a confirmation card showing the tool and
            requestor. Only the second press posts to the existing approval route with its signed CSRF token; that
            route rechecks the challenge, owner-operator and policy, then performs the compare-and-set once. Opening
            a reply never changes a request, and chat writes no second audit or notification trail.
          </>,
        ]}
      />
    </Section>
  );
}
