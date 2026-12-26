import { NextResponse } from "next/server";
import { getEmployeeSession } from "@/features/employee";
import { isEmployeeViewEnabled } from "@/features/employee";
import { getModWorkspaceTelemetry } from "@/features/employee";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("app.api.employee.mod-workspace.telemetry.route");
export const dynamic = "force-dynamic";

export async function GET() {
  if (!isEmployeeViewEnabled()) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const session = await getEmployeeSession();
  if (!session) return NextResponse.json({ error: "Sign in to your employee workspace." }, { status: 401 });
  if (session.mustChangePassword) return NextResponse.json({ error: "Set your permanent password first." }, { status: 403 });
  try {
    const telemetry = await getModWorkspaceTelemetry(session);
    return NextResponse.json({ telemetry }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    log.error("mod_workspace_telemetry_could_not_be_loaded", { error: error });
    return NextResponse.json({ error: "Telemetry is temporarily unavailable." }, { status: 500 });
  }
}
