/**
 * The generated phase review/report currency shared by the phase-artifact
 * writers (delivery infrastructure) and the delegation fan-out reviewer.
 * `kind` mirrors the projects `ReportKind` union ("review" | "report").
 */
export interface GeneratedPhaseArtifact {
  kind: "review" | "report";
  summary: string;
  body: string;
  source: "model" | "local";
  sourceLabel: string;
}
