import "server-only";
import { desc, eq } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { assistantSettings, meetings, scrumNotes } from "@/platform/db/schema/index";
import { agentRosterRepository } from "@/features/agents";
import { defaultOfficeLayout, normalizeOfficeLayout, ROOMS } from "@/features/workspace";
import type { Workspace } from "@/features/workspace";
import type { MeetingDTO } from "../domain/meeting-dto";
import type { ScrumNoteDTO } from "@/features/projects";
import type { ScrumEntry } from "@/shared/scrum";

export function toMeeting(row: typeof meetings.$inferSelect, callerName = "", callerRank: MeetingDTO["callerRank"] = "staff"): MeetingDTO {
  return {
    id: row.id,
    kind: row.kind === "summon" ? "summon" : row.kind === "smallTalk" ? "smallTalk" : "discussion",
    topic: row.topic,
    place: row.place || "scrum",
    placeLabel: "",
    callerId: row.callerId,
    callerName,
    callerRank,
    participantIds: Array.isArray(row.participantIds) ? row.participantIds.filter((id) => Number.isInteger(id)) : [],
    agenda: row.agenda,
    transcript: Array.isArray(row.transcript) ? row.transcript : [],
    source: row.source === "model" ? "model" : "local",
    sourceLabel: row.sourceLabel,
    createdAt: row.createdAt.toISOString(),
  };
}

async function loadMeetingReadContext() {
  const [agents, [layoutRow]] = await Promise.all([
    agentRosterRepository.listRoster(),
    db.select({ value: assistantSettings.value }).from(assistantSettings).where(eq(assistantSettings.key, "office_layout")).limit(1),
  ]);
  let officeLayout;
  try {
    officeLayout = layoutRow?.value ? normalizeOfficeLayout(JSON.parse(layoutRow.value)) : defaultOfficeLayout();
  } catch {
    officeLayout = defaultOfficeLayout();
  }
  return { agents, officeLayout };
}

function withMeetingPlace(
  row: typeof meetings.$inferSelect,
  agents: Awaited<ReturnType<typeof agentRosterRepository.listRoster>>,
  officeLayout: Workspace["officeLayout"],
): MeetingDTO {
  const caller = agents.find((agent) => agent.id === row.callerId);
  const dto = toMeeting(row, caller?.name ?? "Removed bot", caller?.rank ?? "staff");
  const roomName = ROOMS[dto.place]?.name ?? (officeLayout.customRooms ?? []).find((room) => room.id === dto.place)?.name;
  return { ...dto, placeLabel: roomName ?? "Meeting room" };
}

export const meetingReadRepository = {
  async list(workspace?: Workspace, limit = 20): Promise<MeetingDTO[]> {
    const [rows, context] = await Promise.all([
      db.select().from(meetings).orderBy(desc(meetings.createdAt), desc(meetings.id)).limit(Math.min(Math.max(limit, 1), 50)),
      workspace ? Promise.resolve(workspace) : loadMeetingReadContext(),
    ]);
    return rows.map((row) => withMeetingPlace(row, context.agents, context.officeLayout));
  },

  async getById(id: number, workspace?: Workspace): Promise<MeetingDTO | null> {
    const [row] = await db.select().from(meetings).where(eq(meetings.id, id)).limit(1);
    if (!row) return null;

    const context = workspace ?? await loadMeetingReadContext();
    return withMeetingPlace(row, context.agents, context.officeLayout);
  },
};

export function toScrumNote(row: typeof scrumNotes.$inferSelect): ScrumNoteDTO {
  return {
    id: row.id,
    projectId: row.projectId,
    heldAt: row.heldAt.toISOString(),
    summary: row.summary,
    entries: Array.isArray(row.entries) ? (row.entries as ScrumEntry[]) : [],
    source: row.source === "model" ? "model" : "local",
    sourceLabel: row.sourceLabel,
  };
}
