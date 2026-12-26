import { AVATAR_LOOKS } from "@/shared/avatar";
import { sql } from "drizzle-orm";
import {
  agentSkills,
  agents,
  aiModels,
  appState,
  projectMembers,
  projects,
  skills,
  tasks,
  visitors,
} from "@/platform/db/schema/index";
import { db } from "@/platform/db/client";
import { priorityLevelFromLabel } from "@/shared/priority";
import { SKILL_DEFINITIONS } from "@/features/knowledge";
import { AGENTS, MODELS, PROJECTS, SKILLS, dayOffset, type ModelKey } from "./demo-data";
import { ensureDepartmentBackfill } from "./department-backfill";
import { ensureMigrations, isCleanEnterpriseMode } from "@/platform/db/seed/core";

async function run() {
  await ensureMigrations();
  await db.transaction(async (tx) => {
    // The marker's unique insert serializes concurrent first requests in SQLite/libSQL.
    await tx.insert(appState).values({ key: "demo-seed", value: "initializing" }).onConflictDoNothing();
    const [{ n }] = await tx.select({ n: sql<number>`count(*)` }).from(agents);
    if (n > 0) return;

    const modelKeys = Object.keys(MODELS) as ModelKey[];
    const modelRows = await tx
      .insert(aiModels)
      .values(modelKeys.map((k) => ({ ...MODELS[k] })))
      .returning({ id: aiModels.id, modelId: aiModels.modelId });
    const modelId = (k: ModelKey) => modelRows.find((r) => r.modelId === MODELS[k].modelId)?.id ?? null;

    const skillRows = await tx
      .insert(skills)
      .values(SKILLS.map(([name, category]) => ({ name, category, definition: SKILL_DEFINITIONS[name] ?? "" })))
      .returning({ id: skills.id, name: skills.name });
    const skillId = new Map(skillRows.map((r) => [r.name, r.id]));

    const agentRows = await tx
      .insert(agents)
      .values(
        AGENTS.map((a, i) => ({
          name: a.name,
          title: a.title,
          tier: a.tier,
          rank: a.rank,
          department: a.department,
          room: a.room,
          deskIndex: a.desk,
          modelId: modelId(a.model),
          persona: a.persona,
          avatar: AVATAR_LOOKS[i % AVATAR_LOOKS.length].id,
          gender: a.gender ?? AVATAR_LOOKS[i % AVATAR_LOOKS.length].affinity,
          accent: a.accent,
          shirtColor: a.shirtColor,
          hairColor: a.hairColor,
          isOwner: a.owner ?? false,
          shiftStartMin: a.shift,
          breakStartMin: a.shift + 240,
          workMinutes: 540,
          breakMinutes: 60,
          overtimeMinutes: a.overtime ?? 0,
          lunchVenue: a.lunch,
          breakfast: a.breakfast ?? true,
          smoker: a.smoker ?? false,
          sortOrder: i,
        })),
      )
      .returning({ id: agents.id, name: agents.name });
    const agentId = new Map(agentRows.map((r) => [r.name, r.id]));

    const links = AGENTS.flatMap((a) =>
      a.skills.flatMap((name) => {
        const aid = agentId.get(a.name);
        const sid = skillId.get(name);
        return aid && sid ? [{ agentId: aid, skillId: sid }] : [];
      }),
    );
    await tx.insert(agentSkills).values(links);

    for (const p of PROJECTS) {
      const [row] = await tx
        .insert(projects)
        .values({
          code: p.code,
          name: p.name,
          summary: p.summary,
          leadId: agentId.get(p.lead) ?? null,
          startDate: dayOffset(p.start),
          dueDate: dayOffset(p.due),
          standupMin: p.standup,
          priority: p.priority,
          priorityLevel: priorityLevelFromLabel(p.priority),
          kind: "feature",
          managementStyle: p.style,
        })
        .returning({ id: projects.id });

      await tx.insert(projectMembers).values(
        p.members.flatMap((name) => {
          const aid = agentId.get(name);
          return aid ? [{ projectId: row.id, agentId: aid }] : [];
        }),
      );

      await tx.insert(tasks).values(
        p.tasks.map(([title, assignee, status, points], i) => ({
          projectId: row.id,
          assigneeId: agentId.get(assignee) ?? null,
          title,
          status,
          points,
          // Spread updates over the last few days so stand-ups have recent work to report.
          updatedAt: new Date(Date.now() - ((i % 4) * 20 + 3) * 3_600_000),
        })),
      );
    }

    const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);
    await tx.insert(visitors).values([
      {
        fullName: "Marcus Oyelaran", company: "Brightside Audit LLP", purpose: "Meeting",
        hostId: agentId.get("Quill") ?? null, badgeCode: "RAD-4T7K", checkedInAt: ago(190), checkedOutAt: ago(75),
      },
      {
        fullName: "Dana Whitfield", company: "Northwind Logistics", purpose: "Meeting",
        hostId: agentId.get("Sable") ?? null, badgeCode: "RAD-9XQ2", checkedInAt: ago(95),
      },
      {
        fullName: "Priya Raman", company: "", purpose: "Interview",
        hostId: agentId.get("Juno") ?? null, badgeCode: "RAD-M3HD", checkedInAt: ago(28),
      },
    ]);
  });
}


let seeded: Promise<void> | null = null;

export async function ensureSeed(): Promise<void> {
  if (await isCleanEnterpriseMode()) return;
  if (!seeded) {
    seeded = (async () => {
      await run();
      // Promote the legacy org plan + roster departments into the master table.
      await ensureDepartmentBackfill();
    })().catch((err) => {
      seeded = null;
      throw err;
    });
  }
  return seeded;
}

/* ---------- SDLC lifecycle backfill ---------- */


/** Internal memo reset for the demo seed; aggregated by `./seed-memo`. */
export function resetDemoSeedMemo(): void {
  seeded = null;
}
