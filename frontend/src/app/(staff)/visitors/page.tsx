import type { Metadata } from "next";
import VisitorsView from "@/features/workspace/ui/visitors/VisitorsView";
import { loadVisitorsAgents } from "@/features/workspace/server/loaders";
import { getVisitorLog } from "@/features/workspace/infrastructure/visitor-log";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Visitor log" };

export default async function VisitorsPage() {
  const [agents, records] = await Promise.all([loadVisitorsAgents(), getVisitorLog()]);
  return <VisitorsView records={records} agents={agents} />;
}
