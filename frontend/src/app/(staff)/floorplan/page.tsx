import type { Metadata } from "next";
import FloorplanView from "@/features/agents/ui/FloorplanView";
import OfficeLayoutCard from "@/features/agents/ui/OfficeLayoutCard";
import { loadFloorplanData } from "@/features/workspace/server/loaders";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Office floor plan" };

export default async function FloorplanPage() {
  const { agents, officeLayout, dressCode } = await loadFloorplanData();
  return (
    <FloorplanView
      initialLayout={officeLayout}
      agents={agents}
      dressCodeLabel={dressCode?.label}
      dressCodeStyle={dressCode?.style}
    >
      <OfficeLayoutCard agents={agents} layout={officeLayout} />
    </FloorplanView>
  );
}
