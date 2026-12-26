import { checkDatabaseHealth } from "@/features/audit/infrastructure/health";

export const dynamic = "force-dynamic";

export async function GET() {
  const ok = await checkDatabaseHealth();
  return Response.json({ ok }, { status: ok ? 200 : 500 });
}
