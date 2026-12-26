import type { Metadata } from "next";
import { redirect } from "next/navigation";
import TourView from "@/features/tour/ui/TourView";
import { getGuestVisitor, guestGreeting } from "@/features/identity";
import { getGuestTourProjection } from "@/features/workspace/infrastructure/tour-data";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Virtual office tour" };

export default async function TourPage() {
  const visitor = await getGuestVisitor();
  if (!visitor) redirect("/tour/gate");
  const projection = await getGuestTourProjection();
  const greeting = guestGreeting(visitor.fullName, visitor.gender, new Date().getHours());
  return <TourView agents={projection.agents} layout={projection.layout} guestGreeting={greeting} />;
}
