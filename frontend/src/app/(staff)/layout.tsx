import type { ReactNode } from "react";
import { headers } from "next/headers";
import AppShell from "@/components/layout/AppShell";
import { getActingRole } from "@/features/identity";
import { getInboxSummary } from "@/features/notifications/server/inbox-actions";
import { requireStaffAccess } from "@/features/identity";

/** Every staff page independently enforces a session or the explicit local demo mode. */
export default async function StaffLayout({ children }: { children: ReactNode }) {
  // Forwarded by the request proxy; path only, so no bearer is ever put in the login `next`.
  const returnTo = (await headers()).get("x-pathname") ?? undefined;
  const access = await requireStaffAccess({ next: returnTo });
  const session = access.mode === "session" ? access.session : null;
  let inbox: { agentName: string; unread: number } | null = null;
  try {
    const summary = await getInboxSummary();
    inbox = summary ? { agentName: summary.agentName, unread: summary.unread } : null;
  } catch (error) {
    console.error("inbox badge unavailable", error);
  }

  let role: "cto" | "manager" | undefined;
  try {
    role = await getActingRole();
  } catch (error) {
    console.error("acting role unavailable", error);
  }

  return (
    <AppShell
      inbox={inbox}
      role={role}
      account={session ? { username: session.username, enterpriseName: session.enterpriseName, agentName: session.agent.name } : null}
      demoMode={access.mode === "demo"}
      hitlEnabled={access.mode === "session"}
    >
      {children}
    </AppShell>
  );
}
