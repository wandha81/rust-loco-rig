# Workflow library (templates available at project creation)

The workflow picker on the project creation form (`/project/new`) and the `/workflow`
library page are the authority for which workflow definitions exist. Seeded templates:

- **SDLC Workflow — seven phases with a human gate** (`sdlc-seven-phase-workflow`) — the
  default SDLC template; executable via the kickoff delegation profile.
- **Project Delegation — CTO and Lead kickoff** (`project-delegation-kickoff`) — executable
  via the kickoff delegation profile.
- **Priority 1 Critical — Delegated Multi-Agent IT Project Assistant**
  (`project-delegation-priority1`) — gated-assistant profile, auto-selected for Priority 1
  projects; executable via the kickoff delegation profile.
- **UNIFIED DELEGATION GRAPH** (`unified-delegation-otel`) — TDD/RAG StateGraph with human
  gates and OpenTelemetry tracing (ADR-0030). Selecting this template for a project opts
  that project into the unified delegation lifecycle per-project, without needing the
  global `UNIFIED_DELEGATION_GRAPH_ENABLED` flag.

For the live list — including any user-saved workflows and their current execution
profiles — use the `rimora.workflows.list` tool rather than relying on this file.
Custom or imported workflows have no executable runtime profile until one is configured
in code, so a delegation kickoff on them fails closed by design.
