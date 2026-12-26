import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { scrumNoteRepository } from "@/features/projects/infrastructure/scrum-notes";
import { callProvider } from "@/ai/model/gateway";
import { recordNoKeyAiCall } from "@/features/telemetry";
import { resolveKey } from "@/platform/ai/request-shaping";
import { buildScrumEntries, localScrumSummary } from "@/features/meetings/application/scrum";;
import { toScrumNote } from "@/features/meetings/infrastructure/read-models";;
import { skillPromptLine } from "@/features/knowledge";
import { contextPromptBlock } from "@/features/knowledge";
import { scrumReadRepository } from "@/features/projects/infrastructure/scrum-read-model";
import { recordSprintSnapshot } from "@/features/projects/infrastructure/sprint-record";
import { notifyDeliveryRisk, notifySprintClosed } from "@/features/notifications";
import type { AgentRosterDTO } from "@/features/agents";
import type { SkillDTO } from "@/features/knowledge";
import { staffApiAccess } from "@/app/api/helpers/staff-access";
import { readBoundedRequestText, RequestBodyTooLarge } from "@/platform/http/request-body";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("app.api.scrum.route");
/** The lead's own skills, so the stand-up summary speaks from their remit. */
function leadSkillLine(skills: SkillDTO[], lead: AgentRosterDTO): string {
  const assigned = skills.filter((skill) => lead.skillIds.includes(skill.id));
  return assigned.length ? `Your skills: ${skillPromptLine(assigned, 120)}.` : "";
}

export const dynamic = "force-dynamic";

/** Holds a stand-up: gathers each member's update from their tasks and has the lead's model summarise it. */
async function parseScrumBody(req: Request): Promise<{ projectId: number } | Response> {
let body: Record<string, unknown>;
try {
  body = JSON.parse(await readBoundedRequestText(req, 16_384)) as Record<string, unknown>;
} catch (error) {
  if (error instanceof RequestBodyTooLarge) {
    return NextResponse.json({ error: "Request too large." }, { status: 413 });
  }
  return NextResponse.json({ error: "Invalid request." }, { status: 400 });
}
const projectId = Number(body.projectId);
if (!Number.isInteger(projectId)) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  return { projectId };
}

async function summarizeStandup(input: {
  projectId: number;
  readModel: NonNullable<Awaited<ReturnType<typeof scrumReadRepository.load>>>;
  entries: ReturnType<typeof buildScrumEntries>;
}): Promise<{ summary: string; source: "model" | "local"; sourceLabel: string }> {
  const { projectId, readModel, entries } = input;
  const { project, skills, lead, model } = readModel;
  let summary = localScrumSummary(project, entries);
  let source: "model" | "local" = "local";
  let sourceLabel = "Local assistant";

  if (lead && model && resolveKey(model)) {
    const updates = entries
      .map(
        (e) =>
          `${e.name}${e.skills?.length ? ` [skills: ${e.skills.join(", ")}]` : ""}: done — ${e.done.join("; ") || "nothing new"}; working on — ${e.doing.join("; ") || "nothing"}; blockers — ${e.blockers.join("; ") || "none"}.`,
      )
      .join("\n");
    const contextBlock = contextPromptBlock({ shared: readModel.sharedNotes, documents: readModel.contexts, rank: lead.rank });
    const systemPrompt = [
      `You are ${lead.name}, ${lead.title} at RIMORA, facilitating a 15-minute daily stand-up. ${lead.persona}`,
      leadSkillLine(skills, lead),
      contextBlock ? `SHARED AND RANK-SCOPED CONTEXT (Markdown, authoritative):\n${contextBlock.slice(0, 4000)}` : "",
      "Summarise only the updates given, note the skills each person brings to their work, and write plain text only.",
    ]
      .filter(Boolean)
      .join(" ");
    const userTurn = `Project ${project.name}: ${project.summary}\nProgress ${project.progress}% delivered, ${project.expected}% expected by today, ${project.daysLeft} days to the deadline.\n\nUpdates:\n${updates}\n\nSummarise this stand-up in two or three sentences and finish with the single most important next step. Use only the information above.`;
    try {
      summary = await callProvider(
        model,
        model.modelId,
        systemPrompt,
        [{ role: "user", content: userTurn }],
        `rimora-standup-${projectId}-${new Date().toISOString().slice(0, 10)}`,
        {
          defaultUserAgent: readModel.defaultUserAgent,
          workflow: "scrum",
          actorId: lead.id,
          actorName: lead.name,
          promptComponents: {
            systemChars: systemPrompt.length,
            contextChars: contextBlock.length,
            userTurnChars: userTurn.length,
            totalChars: systemPrompt.length + userTurn.length,
          },
        },
      );
      source = "model";
      sourceLabel = model.label;
    } catch (err) {
      log.error("scrum_provider_call_failed", { detail: `scrum provider call failed (${model.provider}/${model.modelId})`, error: err instanceof Error ? err.message : err });
    }
  }
  return { summary, source, sourceLabel };
}

export async function POST(req: Request) {
  const gate = await staffApiAccess();
  if (!gate.ok) return gate.response;
  const parsedBody = await parseScrumBody(req);
  if (parsedBody instanceof Response) return parsedBody;
  const { projectId } = parsedBody;
  try {
    const readModel = await scrumReadRepository.load(projectId);
    if (!readModel) return NextResponse.json({ error: "That project is no longer on the board." }, { status: 404 });
    const { project, agents, skills, lead, model } = readModel;

    const entries = buildScrumEntries(project, { agents, skills });

    const { summary, source, sourceLabel } = await summarizeStandup({ projectId, readModel, entries });
    if (lead && model && !resolveKey(model)) {
      // Same rule as chat: no request was sent, but the assignment is recorded so the gap shows.
      void recordNoKeyAiCall({
        provider: model.provider,
        modelId: model.modelId,
        workflow: "scrum",
        actorId: lead.id,
        actorName: lead.name,
      });
    }

    const row = await scrumNoteRepository.insert({
      projectId,
      leadName: lead?.name ?? "",
      summary: summary.slice(0, 2000),
      entries,
      source,
      sourceLabel,
    });
    // A stand-up is the daily Scrum event, so it records the sprint and today's burndown point.
    try {
      const recorded = await recordSprintSnapshot(project, "standup");
      // A sprint that closes at this stand-up is news for the team and its management chain.
      for (const closed of recorded.closed) {
        await notifySprintClosed({ agents }, {
          project,
          sprintId: closed.id,
          sprintNumber: closed.sprintNumber,
          committedPoints: closed.committedPoints,
          completedPoints: closed.completedPoints,
        });
      }
    } catch (sprintError) {
      log.error("stand_up_sprint_snapshot_failed", { error: sprintError });
    }
    // A stand-up is when the sprint records move, so it is also when a projection can cross a band.
    try {
      await notifyDeliveryRisk({ agents }, project);
    } catch (riskError) {
      log.error("delivery_risk_notification_failed", { error: riskError });
    }
    revalidatePath("/dashboard");
    revalidatePath("/notifications");
    revalidatePath("/audit");
    return NextResponse.json({ note: toScrumNote(row) });
  } catch (err) {
    log.error("scrum_failed", { error: err });
    return NextResponse.json({ error: "The stand-up notes could not be saved. Please try again." }, { status: 500 });
  }
}
