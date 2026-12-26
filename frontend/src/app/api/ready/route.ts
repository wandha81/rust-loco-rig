import { checkDatabaseReadiness } from "@/features/audit/infrastructure/readiness";

export const dynamic = "force-dynamic";

/** Public, read-only deployment probe. Exposes readiness state only, never database diagnostics. */
export async function GET() {
  const ready = await checkDatabaseReadiness();
  return Response.json({ ready }, { status: ready ? 200 : 503 });
}
