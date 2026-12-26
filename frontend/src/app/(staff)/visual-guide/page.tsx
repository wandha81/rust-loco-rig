import type { Metadata } from "next";
import VisualGuideView from "@/features/visual-guide/ui/VisualGuideView";
import { listMermaidDiagrams } from "@/features/visual-guide";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Visual guide" };

/**
 * All Mermaid visualisation lives on this page: the repository diagram library, saved
 * user diagrams, and file or clipboard input. Rendering happens in the browser with a strict
 * Mermaid configuration; saving stores the source text only.
 */
export default async function VisualGuidePage() {
  const savedDiagrams = await listMermaidDiagrams();
  return <VisualGuideView initialSaved={savedDiagrams} />;
}
