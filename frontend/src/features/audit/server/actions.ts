"use server";

import { z } from "zod";
import { staffAccess } from "@/features/identity";
import { defineAction } from "@/platform/actions/define-action";
import { demoRefusal } from "@/platform/actions/access";
import {
  DEMO_MODE_CAPTURE_REFUSAL,
  DEMO_MODE_DESTRUCTIVE_REFUSAL,
} from "@/platform/auth/session-rules";
import { isRetentionWindow } from "../infrastructure/retention-store";
import { validateAiCallSettings } from "@/features/telemetry";
import type { AiCallObservabilitySettingsDTO } from "@/features/telemetry/ui/ai-call-vocab";
import type { RetentionWindow } from "../domain/audit-dto";
import type { ActionResult } from "@/shared/result";
import { archiveObservabilityCalls, saveObservabilitySettings } from "../application/ai-calls";
import { archiveAuditTrail, saveRetentionWindow } from "../application/retention";
import { aiCallArchiveDeps, aiCallSettingsDeps, retentionDeps } from "./deps";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.audit.server.actions");
const captureConfirmRefusal = "Confirm that you understand prompt content will be stored before turning body capture on.";
const notDemo = demoRefusal(staffAccess, DEMO_MODE_DESTRUCTIVE_REFUSAL);

const windowInput = z.transform((raw: { days?: unknown }, ctx) => {
  const days = Number(raw?.days);
  if (isRetentionWindow(days)) return days as RetentionWindow;
  ctx.addIssue({ code: "custom", message: "Choose one of the offered retention windows." });
  return z.NEVER;
});

interface SettingsRaw {
  captureBodies?: unknown;
  maxBodyChars?: unknown;
  retentionDays?: unknown;
  captureConfirmed?: unknown;
}

const settingsInput = z.transform((raw: SettingsRaw, ctx) => {
  const problem = validateAiCallSettings(raw);
  if (problem) {
    ctx.addIssue({ code: "custom", message: problem });
    return z.NEVER;
  }
  return {
    captureBodies: raw.captureBodies as boolean,
    maxBodyChars: raw.maxBodyChars as number,
    retentionDays: raw.retentionDays as number,
    captureConfirmed: raw.captureConfirmed === true,
  };
});

const archiveCallsInput = z.transform((raw: { retentionDays?: unknown }) => ({ retentionDays: raw?.retentionDays }));

const saveWindow = defineAction({
  access: notDemo,
  input: windowInput,
  invalid: "Choose one of the offered retention windows.",
  run: (days: RetentionWindow) => saveRetentionWindow(days, retentionDeps),
  revalidate: [["/audit"]],
  unexpected(error) {
    log.error("saveauditretention_failed", { error: error });
    return { ok: false, error: "The retention window could not be saved. Please try again." };
  },
});

const archiveRows = defineAction({
  access: notDemo,
  input: z.transform(() => ({})),
  invalid: "The archive run could not be started.",
  run: () => archiveAuditTrail(retentionDeps),
  revalidate: [["/audit"], ["/ai-calls"]],
  unexpected(error) {
    log.error("archiveauditrows_failed", { error: error });
    return { ok: false, error: "The archive run failed. Nothing was hidden. Please try again." };
  },
});

const saveSettings = defineAction({
  access: staffAccess,
  input: settingsInput,
  invalid: ({ issues }) => ({ ok: false, error: issues[0].message }),
  authorize: (input, access) => {
    if (access.mode === "demo" && input.captureBodies) return { ok: false, error: DEMO_MODE_CAPTURE_REFUSAL };
    if (input.captureBodies && input.captureConfirmed !== true) return { ok: false, error: captureConfirmRefusal };
    return undefined;
  },
  run: (input, access) => saveObservabilitySettings(input, access.mode === "demo", aiCallSettingsDeps),
  revalidate: [["/ai-calls"]],
  unexpected(error) {
    log.error("saveaicallobservabilitysettings_failed", { error: error });
    return { ok: false, error: "The observability settings could not be saved. Please try again." };
  },
});

const archiveCalls = defineAction({
  access: notDemo,
  input: archiveCallsInput,
  invalid: "The archive run could not be started.",
  run: ({ retentionDays }) => archiveObservabilityCalls({ retentionDays }, aiCallArchiveDeps),
  revalidate: [["/ai-calls"], ["/audit"]],
  unexpected(error) {
    log.error("archiveaicalls_failed", { error: error });
    return { ok: false, error: "The archive run failed. Nothing was hidden. Please try again." };
  },
});

/** Changes the window in force. Validated server-side; `0` keeps everything. */
export async function saveAuditRetention(input: { days: number }): Promise<ActionResult> {
  return saveWindow(input);
}

/** Hides every audit row older than the window. Append-only: one run, one mark per row. */
export async function archiveAuditRows(): Promise<ActionResult<{ runId: number; hidden: number }>> {
  return archiveRows(undefined);
}

/** Saves the observability policy; capture requires the explicit operator confirmation. */
export async function saveAiCallObservabilitySettings(input: {
  captureBodies: boolean;
  maxBodyChars: number;
  retentionDays: number;
  captureConfirmed?: boolean;
}): Promise<ActionResult<AiCallObservabilitySettingsDTO>> {
  return saveSettings(input);
}

/** Hides calls older than the stored window. Archive, never delete. */
export async function archiveAiCalls(input?: { retentionDays?: number }): Promise<ActionResult<{ hidden: number; windowDays: number }>> {
  return archiveCalls(input);
}
