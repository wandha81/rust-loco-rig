import { NextResponse } from "next/server";
import { staffApiAccess } from "@/app/api/helpers/staff-access";
import { getActivePresences } from "@/features/workspace/infrastructure/presence";

export const dynamic = "force-dynamic";

/** Every signed-in employee currently on the floor (staff office view). */
export async function GET() {
  const gate = await staffApiAccess();
  if (!gate.ok) return gate.response;
  const presences = await getActivePresences();
  return NextResponse.json({ presences });
}
