/** Mermaid sources for the visual guide library (static strings; rendered with securityLevel: "strict" — see MermaidDiagram.tsx). */
import { GUIDE_DIAGRAMS_1 } from "./guide-diagram-data-1";
import { GUIDE_DIAGRAMS_2 } from "./guide-diagram-data-2";
import { GUIDE_DIAGRAMS_3 } from "./guide-diagram-data-3";
import type { GuideDiagram } from "./guide-diagram-types";

export type { GuideDiagram } from "./guide-diagram-types";

/** The full visual-guide diagram library, composed from the three per-set data files (slice 4ap). */
export const GUIDE_DIAGRAMS: GuideDiagram[] = [...GUIDE_DIAGRAMS_1, ...GUIDE_DIAGRAMS_2, ...GUIDE_DIAGRAMS_3];
