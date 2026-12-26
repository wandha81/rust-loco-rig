import "server-only";
import { asc, eq, inArray } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { normalizeProjectPolicy } from "@/features/projects";
import { applyDepartmentChanges, type DepartmentWriter } from "../application/settings";
import { departmentWriter, loadDepartments } from "./departments";
import type { ConfigUpdateInput } from "../domain/rimora-config-types";
import type { DepartmentDTO } from "../domain/departments";
import { DEFAULT_MASTER_PROMPT } from "@/features/chat";;
import { Rank } from "@/shared/rank";;
import { normalizeUserAgent } from "@/platform/ai/request-shaping";
import type { ToolAuthorizationPrincipal } from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";
import { assertRimoraApiEnabled, requireRimoraActiveAgent as requireActiveAgent, requireRimoraRanks as requireRanks, isRimoraCSuiteRank } from "@/features/tooling";

const C_SUITE_RANKS: Pick<ReadonlySet<Rank>, "has"> = { has: isRimoraCSuiteRank };



export async function getRimoraConfig() {
  assertRimoraApiEnabled();
  const [settingsRows, departments, dressRows] = await Promise.all([
    db.select().from(s.assistantSettings).where(inArray(s.assistantSettings.key, ["master_prompt", "project_policy", "request_options"])),
    loadDepartments(),
    db.select().from(s.dressCodeDays).orderBy(asc(s.dressCodeDays.date)).limit(50),
  ]);
  const byKey = new Map(settingsRows.map((r) => [r.key, r.value]));
  const masterPrompt = byKey.get("master_prompt") || DEFAULT_MASTER_PROMPT;
  const projectPolicy = normalizeProjectPolicy(byKey.get("project_policy"));
  let defaultUserAgent = "";
  try {
    const parsed = byKey.get("request_options") ? JSON.parse(byKey.get("request_options")!) as { defaultUserAgent?: unknown } : {};
    defaultUserAgent = normalizeUserAgent(parsed.defaultUserAgent);
  } catch { /* fallback empty */ }
  return {
    masterPrompt,
    projectPolicy,
    departments,
    defaultUserAgent,
    dressCodeDays: dressRows.map((d) => ({ date: d.date, label: d.label, style: d.style })),
  };
}

export async function updateRimoraConfig(args: ConfigUpdateInput, principal: ToolAuthorizationPrincipal) {
  assertRimoraApiEnabled();
  const actor = await requireActiveAgent(principal.agentId);
  requireRanks(actor, C_SUITE_RANKS, "Only C-suite bots may modify workspace configuration.");
  if (args.departments !== undefined) {
    // Promote the legacy plan into the master table before diffing against it.
    await loadDepartments();
  }
  const updatedKeys: string[] = [];
  const now = new Date();
  await db.transaction(async (tx) => {
    if (args.masterPrompt !== undefined) {
      await tx.insert(s.assistantSettings).values({ key: "master_prompt", value: args.masterPrompt, updatedAt: now })
        .onConflictDoUpdate({ target: s.assistantSettings.key, set: { value: args.masterPrompt, updatedAt: now } });
      updatedKeys.push("masterPrompt");
    }
    if (args.maxProjectsPerStaff !== undefined) {
      const value = JSON.stringify({ maxProjectsPerStaff: args.maxProjectsPerStaff });
      await tx.insert(s.assistantSettings).values({ key: "project_policy", value, updatedAt: now })
        .onConflictDoUpdate({ target: s.assistantSettings.key, set: { value, updatedAt: now } });
      updatedKeys.push("maxProjectsPerStaff");
    }
    if (args.departments !== undefined) {
      const [currentRows, activeRows] = await Promise.all([
        tx.select().from(s.departments),
        tx.select({ department: s.agents.department }).from(s.agents).where(eq(s.agents.isRetired, false)),
      ]);
      const current: DepartmentDTO[] = currentRows.map((row) => ({ id: row.id, name: row.name, requiredBots: row.requiredBots }));
      const writer: DepartmentWriter = departmentWriter(tx);
      const applied = await applyDepartmentChanges(current, args.departments, activeRows.map((row) => row.department), writer);
      if (!applied.ok) throw new ToolExecutionError("validation", applied.error ?? "The department plan is invalid.");
      updatedKeys.push("departments");
    }
    if (args.defaultUserAgent !== undefined) {
      const value = JSON.stringify({ defaultUserAgent: args.defaultUserAgent });
      await tx.insert(s.assistantSettings).values({ key: "request_options", value, updatedAt: now })
        .onConflictDoUpdate({ target: s.assistantSettings.key, set: { value, updatedAt: now } });
      updatedKeys.push("defaultUserAgent");
    }
    if (args.dressCodeDay) {
      if (args.dressCodeDay.action === "remove") {
        await tx.delete(s.dressCodeDays).where(eq(s.dressCodeDays.date, args.dressCodeDay.date));
      } else {
        await tx.insert(s.dressCodeDays).values({
          date: args.dressCodeDay.date,
          label: args.dressCodeDay.label,
          style: args.dressCodeDay.style,
          updatedAt: now,
        }).onConflictDoUpdate({
          target: s.dressCodeDays.date,
          set: { label: args.dressCodeDay.label, style: args.dressCodeDay.style, updatedAt: now },
        });
      }
      updatedKeys.push("dressCodeDay");
    }
  });
  return { updatedKeys };
}
