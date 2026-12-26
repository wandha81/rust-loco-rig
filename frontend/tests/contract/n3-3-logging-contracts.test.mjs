import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/** N3.3 — per-subsystem console gates. Each file that has adopted the structured logger must stay free of `console.*`.
 * Files are added to MIGRATED as they are converted (ratchet: only grows). */
const MIGRATED = [
  "src/app/api/audit/export/route.ts",
  "src/app/api/employee/mod-workspace/telemetry/route.ts",
  "src/app/api/hitl/pending/route.ts",
  "src/app/api/meetings/route.ts",
  "src/app/api/notify/discord/route.ts",
  "src/app/api/notify/email/route.ts",
  "src/app/api/notify/telegram/route.ts",
  "src/app/api/notify/whatsapp/route.ts",
  "src/app/api/scrum/route.ts",
  "src/features/agents/infrastructure/request-options.ts",
  "src/features/agents/server/catalogue.ts",
  "src/features/agents/server/defaults.ts",
  "src/features/agents/server/management.ts",
  "src/features/agents/server/profiles.ts",
  "src/features/agents/server/removal.ts",
  "src/features/approvals/infrastructure/ingress/telegram.ts",
  "src/features/approvals/infrastructure/token-secrets.ts",
  "src/features/approvals/infrastructure/token.ts",
  "src/features/approvals/server/actions.ts",
  "src/features/audit/server/actions.ts",
  "src/features/chat/server/actions.ts",
  "src/features/chat/server/chat-api.ts",
  "src/features/chat/server/chat-turn-generation.ts",
  "src/features/delegation/infrastructure/audit.ts",
  "src/features/delegation/infrastructure/operational-log.ts",
  "src/features/delivery/infrastructure/async/audit.ts",
  "src/features/delivery/infrastructure/composite-backend.ts",
  "src/features/delivery/infrastructure/cost/audit.ts",
  "src/features/delivery/infrastructure/cr-graph/audit.ts",
  "src/features/delivery/infrastructure/deepagent/report-graph.ts",
  "src/features/delivery/infrastructure/sdlc-reports.ts",
  "src/features/employee/infrastructure/admin.ts",
  "src/features/employee/infrastructure/principal.ts",
  "src/features/employee/server/chat-api.ts",
  "src/features/finance/server/actions.ts",
  "src/features/finance/server/cost-actions.ts",
  "src/features/knowledge/infrastructure/rimora-skill-operations.ts",
  "src/features/knowledge/infrastructure/skills.ts",
  "src/features/knowledge/server/actions.ts",
  "src/features/meetings/infrastructure/meetings.ts",
  "src/features/notifications/infrastructure/event-delivery.ts",
  "src/features/notifications/server/actions.ts",
  "src/features/projects/infrastructure/remote-action-service.ts",
  "src/features/projects/server/actions.ts",
  "src/features/projects/server/creation.ts",
  "src/features/projects/server/membership.ts",
  "src/features/projects/server/phase-gate-actions.ts",
  "src/features/projects/server/phase-reports.ts",
  "src/features/projects/server/phase-risk-actions.ts",
  "src/features/projects/server/phase-status.ts",
  "src/features/projects/server/portfolio.ts",
  "src/features/projects/server/preferences.ts",
  "src/features/projects/server/sprint-record.ts",
  "src/features/projects/server/status-request-resolution.ts",
  "src/features/projects/server/status-request.ts",
  "src/features/projects/server/task-status.ts",
  "src/features/projects/server/verification-pull.ts",
  "src/features/telemetry/infrastructure/ai-call-bodies.ts",
  "src/features/telemetry/infrastructure/ai-calls.ts",
  "src/features/tooling/infrastructure/transport/sidecar/telemetry.ts",
  "src/features/visual-guide/server/actions.ts",
  "src/features/workflows/server/actions.ts",
  "src/features/workspace/infrastructure/seating.ts",
  "src/features/workspace/server/seating.ts",
  "src/features/workspace/server/settings.ts",
  "src/platform/db/client.ts",
  "src/platform/telemetry/provider.ts",
];

for (const file of MIGRATED) {
  test(`${file} logs only through the structured logger`, () => {
    const source = readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /\bconsole\.(log|info|warn|error|debug)\b/);
    assert.match(source, /createLogger\(/);
  });
}
