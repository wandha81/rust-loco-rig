import type { GuideDiagram } from "./guide-diagram-types";

/** Visual-guide diagram entries (set 3 of 3), composed by diagrams.ts. Extracted verbatim (slice 4ap). */
export const GUIDE_DIAGRAMS_3: GuideDiagram[] = [
  {
    key: "project-delegation-flow",
    title: "Project delegation — durable kickoff flow",
    caption:
      "Every project creation queues one durable run when SDLC_PROJECT_DELEGATION_ENABLED is exactly true. The selected /workflow agent nodes become delegated steps; the CTO selects the lead, the CTO and lead produce the kickoff document, and a human approves before any report or staffing write.",
    chart: `flowchart TD
  A["Project created<br/>dashboard or rimora.projects.create"] --> B{"SDLC_PROJECT_DELEGATION_ENABLED<br/>exactly true?"}
  B -->|no| Z["No delegation run queued"]
  B -->|yes| C["project_delegation_runs<br/>queued + workflow snapshot"]
  C --> D["Worker claim<br/>project:delegation-worker:watch"]
  D --> E["Prepare plan<br/>project, candidates and skills"]
  E --> F["CTO selects the Project Lead<br/>model choice, ranked fallback"]
  F --> G["Match workflow agent nodes<br/>phase, title and skill overlap"]
  G --> H["CTO ↔ Lead A2A discussion"]
  H --> I["Lead writes the kickoff draft"]
  I --> J["CTO finalizes the document<br/>summary + Markdown body"]
  J --> K["awaiting_approval<br/>shown on /delegations"]
  K --> L{"Human decision<br/>7-day approval window"}
  L -->|approve| M["Write planning report<br/>team members + phase owners"]
  L -->|reject| N["No report or staffing write"]`,
  },
  {
    key: "project-delegation-use-cases",
    title: "Project delegation — use case diagram",
    caption:
      "Actors and use cases around the durable project kickoff. The operator owns the flag and the human gate; the CTO selects the lead and coordinates; the lead authors the first document; the worker owns durable execution and checkpointing.",
    chart: `flowchart LR
  Human([Human operator])
  CTO([CTO bot])
  Lead([Lead bot])
  Worker([Durable worker])
  UC1(["Create a project"])
  UC2(["Enable the delegation flag"])
  UC3(["Queue a kickoff run"])
  UC4(["Select the Project Lead"])
  UC5(["Match workflow steps to skills"])
  UC6(["Run the CTO/Lead discussion"])
  UC7(["Generate the kickoff document"])
  UC8(["Approve or reject the document"])
  UC9(["Write the report and team"])
  Human --> UC1
  Human --> UC2
  Human --> UC8
  UC1 --> UC3
  UC2 --> UC3
  UC3 --> Worker
  Worker --> UC4
  CTO --> UC4
  Worker --> UC5
  Worker --> UC6
  CTO --> UC6
  Lead --> UC6
  UC6 --> UC7
  Lead --> UC7
  CTO --> UC7
  UC7 --> UC8
  UC8 --> UC9`,
  },
];
