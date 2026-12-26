# Gated Full-Cycle SDLC — Process Workflow

Owner: Prime (CEO). Gate owners named per phase. Each gate needs exit evidence before the next phase opens.

```mermaid
flowchart TD
  A["G0 Intake<br/>Owner: Prime (sponsor) + Atlas (technical fit)<br/>Exit: scope + priority vs quarterly goals"] --> B
  B["G1 Analysis<br/>Owner: Sable (PM)<br/>Exit: signed requirements"] --> C
  C["G2 Design<br/>Owner: Sketch (design), Sable (sign-off)<br/>Exit: accessible design system approved"] --> D
  D["G3 Build<br/>Owner: Juno (Eng Manager)<br/>Exit: code review + CI green"] --> E
  E["G4 Test<br/>Owner: Probe (QA), Tempo (delivery)<br/>Exit: regression + acceptance pass"] --> F
  F["G5 Security &amp; Compliance<br/>Owner: Bastion (security), Quill (compliance)<br/>Exit: access review + evidence logged"] --> G
  G["G6 Deploy<br/>Owner: Relay (DevOps), Orbit (COO risk)<br/>Exit: rollout + rollback rehearsed"] --> H
  H["G7 Maintain / Retire<br/>Owner: Echo (customer), Relay (ops)<br/>Exit: SLA met, retire or iterate"] --> I["Closed"]

  F -->|Reject| C
  E -->|Rework| D
  G -->|Rollback| H
```

## Escalation
Officer to manager to GM to VP to director to C-suite. A gate that cannot produce exit evidence stops the flow; it does not proceed on assumption.

## Cost control
Ledger (CFO) signs budget at G0 and validates run-rate at G5 and G6.
