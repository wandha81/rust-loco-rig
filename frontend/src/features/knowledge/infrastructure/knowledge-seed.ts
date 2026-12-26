import { eq, sql } from "drizzle-orm";
import {
  agents,
  assistantSettings,
  contextDocuments,
  skills,
} from "@/platform/db/schema/index";
import { db } from "@/platform/db/client";
import { SKILL_DEFINITIONS } from "../domain/skill";
import { SHARED_CONTEXT_KEY } from "../domain/context";
import { resolveCeo } from "@/platform/auth/ceo";
import { isCleanEnterpriseMode } from "@/platform/db/seed/core";

let skillDefinitions: Promise<void> | null = null;

/**
 * Gives any skill stored before definitions existed the seeded definition for its name.
 * Idempotent, and only touches rows whose definition is still blank, so a CEO-authored
 * definition is never overwritten.
 */
export function ensureSkillDefinitions(): Promise<void> {
  if (!skillDefinitions) {
    skillDefinitions = backfillSkillDefinitions().catch((err) => {
      skillDefinitions = null;
      throw err;
    });
  }
  return skillDefinitions;
}

async function backfillSkillDefinitions(): Promise<void> {
  const rows = await db.select({ id: skills.id, name: skills.name, definition: skills.definition }).from(skills);
  for (const row of rows) {
    const seeded = SKILL_DEFINITIONS[row.name];
    if (row.definition.trim() || !seeded) continue;
    await db.update(skills).set({ definition: seeded }).where(eq(skills.id, row.id));
  }
}

/* ---------- context documents and the shared context ---------- */

const SEED_CONTEXTS: { title: string; audience: string; body: string }[] = [
  {
    title: "Company operating principles",
    audience: "staff",
    body: `Everyone at RIMORA reads this note, whatever their rank.

- **Report the truth early.** A slip raised on day two is a plan change; the same slip on day twelve is a surprise.
- **Name the owner.** Every action has one named person and a date.
- **Keep the board current.** If the work moved, the card moves the same day.
- **Ask up the chain, not around it.** The ladder exists so questions reach someone who can answer them.`,
  },
  {
    title: "Officer escalation path",
    audience: "officer",
    body: `Officers own a specialism and report to a manager. Use this path before escalating further.

| Situation | First contact | Escalate to |
| --- | --- | --- |
| Blocked on another team | Your manager | General Manager |
| Delivery risk on a live project | Project lead | Manager, then GM |
| Security or credential concern | Manager | CTO, immediately |
| Cost or vendor commitment | Manager | CFO |

Bring the fact, the impact and the decision you need. Never escalate a problem without those three.`,
  },
  {
    title: "Management reporting standard",
    audience: "manager",
    body: `Managers, GMs, VPs and directors follow this when reporting upward.

1. **One screen.** Status, risk, decision needed.
2. **Numbers first.** Points delivered, points remaining, sprints closed, trend.
3. **Risk with a date.** "Integration test environment slips to 21 Nov" beats "testing is at risk".
4. **Ask for the decision you need**, not for sympathy.

Stand-up output is recorded, so quote the sprint record rather than reconstructing it from memory.`,
  },
  {
    title: "C-suite quarterly priorities",
    audience: "cto",
    body: `Restricted to the C-suite. Each quarter the executive team agrees no more than four priorities.

## This quarter

1. Ship the delivery board refresh (owner: CTO).
2. Close the audit findings on access control (owner: COO, evidence: CFO).
3. Hold engineering attrition under 8% (owner: CTO).
4. Keep run-rate flat while the portfolio grows (owner: CFO).

Anything that does not serve these four waits. If a project request competes with them, say which priority it displaces.`,
  },
];

const SEED_SHARED_NOTES = `## How this workspace is run

RIMORA is a simulated enterprise: every bot has a rank, a room and a model, and the board is the single source of delivery truth.

- **Projects** on the board are live unless archived. Progress is story points delivered over story points committed.
- **Ceremonies**: a two-week sprint for Scrum-run projects, with stand-ups recorded against the sprint.
- **Meetings** are formal once they are booked with an agenda; the transcript is kept.
- **Escalation** follows the ladder: officer → manager → GM → VP → director → C-suite.

The sections below are added automatically from the live records. Edit this preamble in Context management; switch the generated sections on or off there too.`;

let contexts: Promise<void> | null = null;

/** Seeds the starter context documents and the shared-context setting once per database. */
export async function ensureContextSeed(): Promise<void> {
  if (await isCleanEnterpriseMode()) return;
  if (!contexts) {
    contexts = backfillContexts().catch((err) => {
      contexts = null;
      throw err;
    });
  }
  return contexts;
}

async function backfillContexts(): Promise<void> {
  const [{ n }] = await db.select({ n: sql<number>`count(*)` }).from(contextDocuments);
  const ownerRows = await db
    .select({ id: agents.id, rank: agents.rank, isOwner: agents.isOwner, isRetired: agents.isRetired })
    .from(agents)
    .where(eq(agents.isOwner, true));
  const authorId = resolveCeo(ownerRows)?.id ?? null;

  if (Number(n) === 0) {
    await db.insert(contextDocuments).values(
      SEED_CONTEXTS.map((context) => ({ title: context.title, body: context.body, audience: context.audience, authorId })),
    );
  }

  const setting = await db
    .select({ key: assistantSettings.key })
    .from(assistantSettings)
    .where(eq(assistantSettings.key, SHARED_CONTEXT_KEY))
    .limit(1);
  if (!setting.length) {
    await db.insert(assistantSettings).values({
      key: SHARED_CONTEXT_KEY,
      value: JSON.stringify({ notes: SEED_SHARED_NOTES, includeProjects: true, includeActivity: true, includeMeetings: true }),
    });
  }
}

/* ---------- sprint history ---------- */



/** Internal memo reset for the shared-context seed; aggregated by the workspace seed seam. */
export function resetContextsMemo(): void {
  contexts = null;
}
