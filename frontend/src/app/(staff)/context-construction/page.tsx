import type { Metadata } from "next";
import ContextConstructionView from "@/features/knowledge/ui/ContextConstructionView";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Context Construction" };

export default function ContextConstructionPage() {
  return <ContextConstructionView />;
}
