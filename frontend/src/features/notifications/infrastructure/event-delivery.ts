import { eq } from "drizzle-orm";
import {db} from "@/platform/db/client";
import { assistantSettings, notifications } from "@/platform/db/schema/index";
import { rankLabel } from "@/shared/rank";;
import { Rank } from "@/shared/rank";;
import type { AgentRosterDTO } from "@/features/agents";
import { RISK_LEVEL_ORDER, formatWindow, projectRisk, type ProjectRiskInput } from "@/features/delivery";;
import { currentSprintNumber } from "@/features/projects";
import { todayUtc } from "@/features/projects";
import { contextRecipients, incidentRecipients, projectHref } from "./recipients";
import { createNotificationEventUseCases, type NotificationEventRow } from "../application/events";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.notifications.infrastructure.event-delivery");
const CHUNK = 50;

async function emit(rows: NotificationEventRow[]): Promise<number> {
  const unique = new Map<string, NotificationEventRow>();
  for (const row of rows) unique.set(`${row.agentId}:${row.dedupeKey}`, row);
  const values = [...unique.values()];
  if (!values.length) return 0;
  try {
    let written = 0;
    for (let index = 0; index < values.length; index += CHUNK) {
      const chunk = values.slice(index, index + CHUNK);
      await db.insert(notifications).values(chunk).onConflictDoNothing();
      written += chunk.length;
    }
    return written;
  } catch (error) {
    log.error("notification_fan_out_failed", { error: error });
    return 0;
  }
}

const RISK_BAND_KEY = (projectId: number) => `risk_band:${projectId}`;
const eventUseCases = createNotificationEventUseCases<AgentRosterDTO, ProjectRiskInput>({
  emit,
  incidentRecipients,
  contextRecipients: (audience, agents) => contextRecipients(audience as Rank, agents),
  projectHref,
  rankLabel: (rank) => rankLabel(rank as Rank),
  todayUtc,
  currentSprintNumber,
  riskOrder: RISK_LEVEL_ORDER,
  projectRisk,
  formatWindow: (window) => formatWindow(window as Parameters<typeof formatWindow>[0]),
  async readAnnouncedRiskBand(projectId) {
    const [stored] = await db.select({ value: assistantSettings.value })
      .from(assistantSettings).where(eq(assistantSettings.key, RISK_BAND_KEY(projectId))).limit(1);
    return stored?.value ?? undefined;
  },
  async storeAnnouncedRiskBand(projectId, band) {
    await db.insert(assistantSettings).values({ key: RISK_BAND_KEY(projectId), value: band, updatedAt: new Date() })
      .onConflictDoUpdate({ target: assistantSettings.key, set: { value: band, updatedAt: new Date() } });
  },
});

export const {
  notifyStatusRequest,
  notifyBlockedTask,
  notifySprintClosed,
  notifyGateClosed,
  notifyMeetingSummon,
  notifyContextPublished,
  notifyDeliveryRisk,
  notifyToolApprovalPending,
  notifyMeetingConfirmationPending,
} = eventUseCases;
