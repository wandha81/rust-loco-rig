# RIMORA target file structure — manual review proposal

**Status:** proposal for review; no source files have been moved or rewritten by this document.

**Date:** 2026-12-24

**Branch:** `arena/530b8e41-rimora`

## 1. Purpose and review request

This document is the detailed file-structure plan for RIMORA's Clean Code Architecture reorganization. It incorporates the additional peer target-layout review supplied in chat and reconciles it with the [final architecture review](../reviews/2026-12-24-final-review.md).

The immediate deliverable is the target structure and migration plan only. The next step after manual approval will be small, tested vertical slices—not a mass rename.

Related governance artifacts: [ADR-2026-12-24-01](../adr/2026-12-24-clean-code-architecture-target.md) · [implementation change request](../change-requests/20261224T000000Z-clean-code-architecture-migration.md) · [Arena implementation prompt](arena-implementation-prompt.md).

### Review questions

Please review especially:

1. Is `features/delivery` an acceptable bounded context, or should its SDLC modules be split between `features/projects` and `features/delegation`?
2. Is it acceptable to put cross-feature staff-page view models in `app/(staff)/page-contracts.ts`, while keeping feature DTOs in their owning features?
3. Are generic authentication primitives in `platform/auth` clearly separated from staff/employee identity policy in `features/identity`?
4. Are product RIMORA tool operations separated from generic tool transport and from the owning project/finance/meeting/knowledge features?
5. Are the proposed worker entrypoints compatible with the existing Node loader and production image?
6. Which temporary compatibility forwarders are acceptable during each migration slice?

## 2. Peer layout disposition

The supplied peer layout is a good starting point. The following modifications are intentional.

| Peer proposal | Disposition in this plan | Reason |
| --- | --- | --- |
| `app` is the Next.js delivery layer | **Accept** | Preserve all existing URLs and route groups. |
| `features/<feature>/{domain,application,infrastructure,server,ui}` | **Accept, but do not create empty layers** | Existing feature slices are useful; add layers only when a responsibility exists. |
| `components/ui` and `components/layout` | **Accept with a correction** | `BotAvatar`, agent metadata, and feature panels are not generic design-system primitives. |
| `src/lib/types.ts` becomes feature DTOs plus `shared` contracts | **Accept with a correction** | Cross-feature staff-page view models belong in `app/(staff)/page-contracts.ts`, not in a global type hub or `shared`. |
| `src/ai/tools/**` moves to `features/tooling` | **Split by responsibility** | Product RIMORA operations belong to their owning features; provider transport belongs to `platform/ai`; tool orchestration belongs to `features/tooling`. |
| `src/ai/model/**` moves to `platform/ai` | **Accept only after dependency extraction** | The current gateway imports legacy audit, DTO, and tooling modules. Move those dependencies behind ports first. |
| `src/ai/tracing/**` is split between AI and telemetry | **Accept** | Provider instrumentation is platform infrastructure; product cost/read models remain in telemetry/audit features. |
| `src/platform/db/seed/` moves to feature infrastructure or composition | **Accept** | Platform DB should provide generic connection/migration primitives, not product seed policy. |
| Worker loops move to `src/workers`; scripts become entrypoints | **Accept with packaging work** | Update the Node loader, package scripts, Dockerfile, and Compose together. |
| `delivery` is optional | **Recommend keeping it initially** | It gives the SDLC harness one owner. If rejected, split the same modules explicitly between projects and delegation; do not leave them in `src/lib`. |

## 3. Target conventions

### 3.1 Feature contract

```text
features/<bounded-context>/
├── domain/              # pure entities, invariants, policies, and domain DTOs
├── application/         # use cases, application input/output types, and ports
├── infrastructure/      # server-only Drizzle, HTTP, filesystem, and provider adapters
├── server/              # Next.js actions, loaders, and ingress composition
├── ui/                  # feature-specific React components and browser adapters
└── index.ts             # narrow, deliberate public API
```

Rules:

- A folder is created only when it contains a real responsibility.
- `domain` and `application` never import Next, React, Node built-ins, Drizzle, libSQL, or infrastructure.
- `infrastructure` implements application ports and may use platform adapters.
- `server` and `app` compose use cases and adapters. Transport authentication, HTTP parsing, and response mapping belong there; authorization policy belongs in application/domain or an identity port.
- `ui` never imports `infrastructure`, `platform`, `@/db`, or server-only modules.
- Cross-feature dependencies use a public feature API or an injected port, never another feature's internal infrastructure.
- A `platform` module must not import a feature application port. If platform needs an audit, prompt, telemetry, or tool callback, define that pure port in `shared` or in the consuming platform contract; the owning feature adapter implements it. This preserves the dependency direction below.
- `index.ts` is not a dumping ground. It exports only the public contracts and use cases needed by other delivery contexts.
- Feature DTOs have an owner. Pure contracts used by several bounded contexts may live in `shared`; cross-feature page view models may live in `app`.

### 3.2 Dependency direction

```text
app / components/layout
  → feature public APIs, explicitly supplied server actions, and page view models

feature server
  → feature application + infrastructure wiring + identity/HTTP ports

feature application
  → feature domain + shared contracts + injected ports

feature infrastructure
  → implements application ports + uses platform/db, platform/http, platform/ai, or platform/config

feature ui
  → feature contracts + components/ui + browser-only adapters

platform
  → shared and other platform modules only

shared
  → shared only

workers
  → feature public application APIs + explicit infrastructure wiring
```

## 4. Detailed target `src` tree

The trees below are a target inventory, not a claim that every listed file already exists or that moves have happened. Existing filenames are retained where practical; brace notation groups related files, and proposed extraction or split destinations are new targets. The mapping tables identify source responsibilities, and Slice 0 must produce a source-by-source inventory before any move.

```text
src/
├── instrumentation.ts                               # Node-only composition root; no business logic
├── proxy.ts                                         # thin Next.js entrypoint; policy extracted below
├── app/                                             # Next.js delivery only
│   ├── layout.tsx
│   ├── globals.css
│   ├── error.tsx
│   ├── loading.tsx
│   ├── not-found.tsx                                # proposed small delivery addition
│   ├── proxy-policy.ts                              # proposed route allowlist/session composition
│   ├── icon.png
│   ├── (staff)/
│   │   ├── layout.tsx                               # access + server composition
│   │   ├── navigation.ts                            # proposed nav composition config
│   │   ├── page-contracts.ts                        # proposed cross-feature page view models
│   │   ├── page.tsx
│   │   ├── account/page.tsx
│   │   ├── agents/page.tsx
│   │   ├── ai-calls/page.tsx
│   │   ├── audit/page.tsx
│   │   ├── audit/actor/[key]/page.tsx
│   │   ├── audit/approvals/page.tsx
│   │   ├── audit/tool/[requestId]/page.tsx
│   │   ├── chat-tool-gates/page.tsx
│   │   ├── chats/page.tsx
│   │   ├── context-construction/page.tsx
│   │   ├── contexts/page.tsx
│   │   ├── dashboard/page.tsx
│   │   ├── delegations/page.tsx
│   │   ├── finance/page.tsx
│   │   ├── floorplan/page.tsx
│   │   ├── guide/page.tsx
│   │   ├── management/page.tsx
│   │   ├── meetings/page.tsx
│   │   ├── meetings/[runId]/page.tsx
│   │   ├── meetings/pending/[runId]/page.tsx
│   │   ├── notifications/page.tsx
│   │   ├── organization/page.tsx
│   │   ├── project/[projectId]/page.tsx
│   │   ├── project/new/page.tsx
│   │   ├── skills/page.tsx
│   │   ├── staffing/page.tsx
│   │   ├── tool-approvals/page.tsx
│   │   ├── tool-approvals/[requestId]/page.tsx
│   │   ├── visitors/page.tsx
│   │   ├── visual-guide/page.tsx
│   │   └── workflow/page.tsx
│   ├── api/                                         # thin HTTP adapters only
│   │   ├── helpers/staff-access.ts                  # proposed thin NextResponse adapter
│   │   ├── audit/export/route.ts
│   │   ├── chat/route.ts
│   │   ├── chat/feedback/route.ts
│   │   ├── deepagent/continue/route.ts
│   │   ├── employee/chat/route.ts
│   │   ├── employee/mod-workspace/telemetry/route.ts
│   │   ├── employee/presence/route.ts
│   │   ├── employee/smart-workstation/fallback/route.ts
│   │   ├── employee/smart-workstation/preferences/route.ts
│   │   ├── employee/smart-workstation/swarm/route.ts
│   │   ├── health/route.ts
│   │   ├── hitl/pending/route.ts
│   │   ├── mcp/route.ts
│   │   ├── mcp/github/route.ts
│   │   ├── mcp/google_drive/route.ts
│   │   ├── mcp/jira/route.ts
│   │   ├── mcp/rimora/route.ts
│   │   ├── meetings/route.ts
│   │   ├── meetings/[runId]/resume/route.ts
│   │   ├── notify/discord/route.ts
│   │   ├── notify/email/route.ts
│   │   ├── notify/telegram/route.ts
│   │   ├── notify/whatsapp/route.ts
│   │   ├── otel/v1/traces/route.ts
│   │   ├── presence/route.ts
│   │   ├── ready/route.ts
│   │   ├── sandbox-exec/runs/route.ts
│   │   ├── scrum/route.ts
│   │   ├── tool-approvals/[requestId]/route.ts
│   │   ├── tools/route.ts
│   │   └── tools/artifacts/[id]/route.ts
│   ├── .well-known/oauth-protected-resource/[[...path]]/route.ts
│   ├── employee/
│   │   ├── page.tsx
│   │   └── [employeeId]/{password,workstation}/page.tsx
│   ├── login/page.tsx
│   ├── mod-workspace/page.tsx
│   ├── mods-workspace/page.tsx
│   ├── smart-workstation/page.tsx
│   ├── smart-workstation/floorplan/page.tsx
│   └── tour/{page.tsx,gate/page.tsx}
│
├── components/
│   ├── ui/
│   │   ├── index.ts
│   │   ├── chip.tsx
│   │   ├── button.tsx                               # proposed if not supplied by globals
│   │   ├── page-header.tsx
│   │   ├── progress.tsx
│   │   ├── local-time.tsx
│   │   ├── use-mounted.ts
│   │   └── LiveRefresh.tsx                               # generic browser refresh primitive
│   └── layout/
│       ├── AppShell.tsx                             # presentational shell
│       ├── ThemeSwitcher.tsx
│       ├── theme.ts                                 # pure theme normalization + browser adapter
│       └── navigation-types.ts
│
├── features/                                        # detailed in section 5
├── platform/                                        # detailed in section 6
├── shared/                                          # detailed in section 7
└── workers/                                         # detailed in section 8
```

### Important app-layer corrections

- `src/app/api/notify/remote-execution.ts` is a helper, not a route. Move its use case to `features/approvals/application/remote-execution.ts`; leave only the HTTP route in `app/api`.
- `src/instrumentation.ts` remains a thin Node composition root for workspace bootstrap and telemetry wiring; it must not contain feature business rules. `src/proxy.ts` remains a thin Next.js entrypoint, with the route allowlist and staff-cookie composition extracted to `app/proxy-policy.ts`; identity supplies session primitives rather than owning the route inventory.
- `src/components/staff-page-contracts.ts` aggregates agents, projects, finance, knowledge, and workspace types. Move it to `app/(staff)/page-contracts.ts` as delivery composition, or split it into feature-owned props. Do not put it in `shared`.
- `AppShell` may receive navigation items and callbacks from the staff layout. It should not import feature server actions or feature panels directly.
- Existing route URLs, dynamic parameters, route groups, and response contracts remain unchanged.

## 5. Detailed feature target trees

### 5.1 `features/agents`

```text
features/agents/
├── domain/{catalogue,defaults,directive,model-usage,profile,roster-dto}.ts
├── application/{catalogue,defaults,management,profiles,removal}.ts
├── infrastructure/{catalogue,defaults,management,profiles,removal,request-options,roster}.ts
├── server/{actions,catalogue,defaults,management,model-request,profiles,removal}.ts
├── ui/
│   ├── bot-model-store.ts
│   ├── BotAvatar.tsx                                # extracted from components/ui.tsx
│   ├── AgentsConsole.tsx
│   ├── AvatarPreview.tsx
│   ├── DirectiveEditor.tsx
│   ├── EmployeeAccessCard.tsx
│   ├── EnterpriseLifecycleCard.tsx
│   ├── FloorplanPreview.tsx
│   ├── FloorplanView.tsx
│   ├── HeaderEditor.tsx
│   ├── OfficeLayoutCard.tsx
│   └── OfficeLayoutEditor.tsx
└── index.ts                                         # narrow public API
```

Agent-specific tier colors, avatar rendering, and agent DTOs stay here. They do not become generic `components/ui` contracts.

### 5.2 `features/approvals`

```text
features/approvals/
├── domain/{decision,policy,request}.ts
├── application/
│   ├── {approval-requests,channel-events,decide,delivery,execute,expire,pending-approvals,preview}.ts
│   └── remote-execution.ts                          # from app/api/notify/remote-execution.ts
├── infrastructure/
│   ├── {approvals,channel-events,chat-resume,delivery,execution-dto,execution-maintenance,execution,preview,remote-approval-store,token-secrets,tool-approver-telegram,tool-approver}.ts
│   ├── ingress/{session,telegram}.ts
│   └── legacy-{compat,transaction-lock}.ts          # temporary compatibility only
├── server/{actions,deps}.ts
├── ui/
│   ├── HitlCenter.tsx
│   ├── HitlDialog.tsx
│   ├── ToolApprovalDecision.tsx
│   └── PocAdvisoryReviews.tsx
└── index.ts
```

A projects action port is injected into remote execution. Approvals must not import project infrastructure directly.

### 5.3 `features/audit`

```text
features/audit/
├── domain/{span-bounds,ai-call-span-projection}.ts   # pure allow-list and console projections
├── application/{ai-calls,retention,trace-spans,ai-call-attempt}.ts
├── infrastructure/
│   ├── {ai-calls,health,media-actor,readiness,retention,trace-callback,body-paths,bodies}.ts
│   └── ai-call-spans.ts                             # product span/audit repository port adapter
├── server/{actions,deps,trace-spans}.ts
├── ui/
│   ├── AiCallsConsole.tsx
│   ├── EndpointCells.tsx
│   ├── PromptComponents.tsx
│   ├── AuditRetentionPanel.tsx
│   ├── ApprovalChannelEvents.tsx
│   └── ObservabilitySettings.tsx
└── index.ts
```

The AI-call modules are split by responsibility: audit owns DTO/redaction/retention rules and persistence, while provider usage extraction moves to `platform/ai/transforms`. Span and body storage are exposed through ports so `platform/ai` never imports audit or feature infrastructure.

### 5.4 `features/chat`

```text
features/chat/
├── domain/
│   ├── session.ts                                   # extracted pure session rules
│   ├── deep-links.ts                                # extracted pure token parsing
│   └── decisions.ts                                 # extracted pure decision rules
├── application/
│   ├── chat-turn.ts                                 # extracted API orchestration use case
│   ├── {conversations,chat-feedback,chat-tool-gates,decisions}.ts
│   └── staff-chat-prompt.ts                         # from staff-chat-assistant.ts
├── infrastructure/
│   ├── {messages,chat-context,chat-feedback,chat-tool-gates,deep-links,staff-post-read-model}.ts
│   └── chat-sessions.ts                             # from src/lib/chat-sessions.ts
├── server/{actions,chat-api,deps}.ts
├── ui/
│   ├── {ChatComposer,ListenButton}.tsx
│   ├── {speech-text,use-voice-chat,voice-session,voice}.ts
│   ├── ChatsConsole.tsx
│   ├── ChatFeedbackPanel.tsx
│   ├── ChatToolGatesConsole.tsx
│   └── ChatQuickResponseButtons.tsx
└── index.ts
```

`src/lib/chat-sessions.ts` becomes a scoped **staff** chat infrastructure adapter; its agent-management re-exports belong to the agents public API and its prompt rules belong to chat application/domain. The employee account-scoped repository in `features/employee/infrastructure/chat-sessions.ts` remains employee-owned—do not merge the two principal models. Staff and employee principal checks are part of this slice, not a later cleanup. Employee-specific prompt composition belongs to `features/employee/application/chat-prompt.ts`; shared chat UI may be reused through feature public APIs.

### 5.5 `features/delegation`

```text
features/delegation/
├── domain/{context-broker,evidence-adapter,gate-decision,gate-notification,lifecycle,phase-policy,unified-delegation}.ts
├── application/{delegation,lifecycle,dispatch,reports,context}.ts
├── infrastructure/
│   ├── {approval-ledger,context-broker,delegation-read-model,delegation,evidence-adapters,gate-claim,gate-notification,initial-documents,lifecycle-claim,lifecycle-runner,operational-log,seal,unified-gates,unified-graph,unified-runner,unified-state,unified-work}.ts
│   └── runtime/{project-delegation-runtime,project-delegation-runtime-store}.ts
├── server/{actions,deps,lifecycle-actions}.ts
├── ui/
│   ├── CockpitLifecycleGate.tsx
│   ├── ProjectDelegationActions.tsx
│   ├── ProjectLifecycleGateActions.tsx
│   └── DelegationCockpit.tsx
└── index.ts
```

Project aggregate rules remain in `features/projects`. Delegation owns orchestration, lifecycle claims, dispatch, reports, and runtime coordination. SDLC-harness delegation files are split by the same domain/application/infrastructure rule rather than copied wholesale.

### 5.6 `features/delivery` — proposed new bounded context

```text
features/delivery/
├── domain/
│   ├── sdlc.ts
│   ├── phases.ts
│   ├── risk.ts
│   ├── verification.ts
│   ├── cr-graph/contracts.ts
│   └── gates/{constants,criteria}.ts
├── application/
│   ├── async-tasks.ts
│   ├── artifact-publish.ts
│   ├── cost/{estimate,budget,pricing}.ts
│   ├── cr-graph/{plan,triage,verify}.ts
│   └── gates/{dossier,evaluate,evidence,guard,review}.ts
├── infrastructure/
│   ├── artifact-storage.ts
│   ├── versioned.ts
│   ├── virtual-path.ts
│   ├── async/{audit,flags,runner,tasks}.ts
│   ├── cost/{audit,ledger,promote}.ts
│   ├── cr-graph/{audit,ledger,controller}.ts
│   ├── gates/{ledger}.ts
│   ├── sandbox/{sandbox-client,sandbox-exec-client,sandbox-transport,sandbox-exec-transport,sandbox-exec-paths}.ts
│   └── skills/{backfill,frontmatter,pointers,sync}.ts
├── server/{actions,loaders}.ts
├── ui/{PhaseGatePanel.tsx,ProjectionPanel.tsx}
└── index.ts
```

Within each SDLC subdomain, pure rules go to `domain`, orchestration goes to `application`, and DB/network/filesystem adapters go to `infrastructure`. The exact source-to-target mapping is in section 9; it is not a mechanical one-to-one copy.

If this context is rejected, the same modules go to `features/projects` (project/phase/artifact ownership) and `features/delegation` (dispatch/lifecycle/async coordination). They must not remain in `src/lib`.

### 5.7 `features/employee`

```text
features/employee/
├── domain/
│   ├── {department-scope,destination,fallback-tasks,mod-workspace-display,mod-workspace-format,mod-workspace-widget-plan,workstation-preferences,types}.ts
├── application/{admin,principal,state,chat-prompt,workstation}.ts
├── infrastructure/
│   ├── {admin,chat-read-model,chat-sessions,employee-view,fallback-workstation,mod-workspace,principal,session,smart-workstation,swarm-workstation,workstation-preferences,workstation-projection,workstation-tasks}.ts
├── server/{admin-actions,deps,principal-actions}.ts
├── ui/
│   ├── {AgentSwarmControl,EmployeeChatContent,EmployeeChatPanel,EmployeeDisabled,EmployeeFallbackTaskList,EmployeeGateForm,EmployeePasswordForm,EmployeeWorkstationView,LocalFallbackDesk,ModWorkspaceConsole,SmartVirtualOfficeScene,SmartWorkstationFloorplanEditor,SmartWorkstationPanels}.tsx
│   └── employee-avatar-glb.ts
└── index.ts
```

`src/lib/employee/**` contains many forwarding modules. The actual use cases and adapters remain in the layers above; duplicate forwarding paths are removed after callers migrate. Employee chat browser storage is account-scoped in this slice.

### 5.8 `features/finance`

```text
features/finance/
├── domain/{finance,forecast-series,forecast-year-over-year,forecast,read-projection,types}.ts
├── application/{budget,cost-breaker,cost-promotion,ledger,rimora-summary,view}.ts
├── infrastructure/{cost,ledger,page-read-model,read-repository,view,workspace}.ts
├── server/{actions,actor,cost-actions,deps}.ts
├── ui/FinanceConsole.tsx
└── index.ts
```

RIMORA finance tool adapters call these application ports; they do not duplicate finance writes in `features/tooling`.

### 5.9 `features/identity`

```text
features/identity/
├── domain/guest-gate.ts
├── application/auth.ts
├── infrastructure/{auth,bootstrap,credentials,guest,operator,rate-limit,session}.ts
├── server/{access,auth-actions,owner-ceo}.ts
├── ui/{LoginForm,AccountForm,WorkspaceIdCard}.tsx
└── index.ts
```

`platform/auth` retains only generic password hashing, constant-time comparison, cookie/session primitives, and pure session rules; demo/credential/product policy is split as detailed in section 6. Staff roles, owner-CEO policy, employee policy, and workspace identity remain in this feature or the relevant employee/workspace feature.

### 5.10 `features/knowledge`

```text
features/knowledge/
├── domain/{context,skill}.ts                        # extracted pure validation/projection rules
├── application/{contexts,skills}.ts
├── infrastructure/{contexts,skill-queries,skills}.ts
├── server/{actions,deps,loaders}.ts
├── ui/{ContextsConsole,ContextConstructionView,SkillsConsole}.tsx
└── index.ts
```

Skill/context ingestion and retrieval evidence are separate responsibilities. Retrieval contracts live in `features/retrieval`; knowledge owns the documents and skills themselves.

### 5.11 `features/meetings`

```text
features/meetings/
├── domain/{meeting,runtime}.ts
├── application/convene.ts
├── infrastructure/{convene-read-model,meetings,read-models,worker-read-model,runtime-store}.ts
├── server/{actions,deps}.ts
├── ui/{MeetingComposer,MeetingRunActions}.tsx
├── ui/run-status.ts
└── index.ts
```

Meeting runtime, caller views, HITL coordination, worker configuration, and worker pools are extracted from `src/lib/meeting-*` into the appropriate layer. `workers/meetings` is only the process entrypoint.

### 5.12 `features/notifications`

```text
features/notifications/
├── application/{events,inbox,recipients}.ts
├── infrastructure/
│   ├── {approval-delivery,event-delivery,inbox,recipients,router,webhook-security}.ts
│   └── channels/{base,discord,email,http,telegram,whatsapp}.ts
├── server/{actions,deps}.ts
├── ui/{labels.ts,NotificationsView.tsx}
└── index.ts
```

Notification channel credentials and transports remain infrastructure. Notification business rules and recipient policy remain application/domain.

### 5.13 `features/projects`

```text
features/projects/
├── domain/{creation,project-policy,project,scrum,sprint}.ts
├── application/
│   ├── {activity,creation,membership,phase-reports,phase-status,portfolio,preferences,sprint-record,status-request-resolution,status-request,task-status,verification-pull}.ts
├── infrastructure/
│   ├── {action-context,creation,membership,phase-gates,phase-reports,phase-risk,phase-status,portfolio-read-model,portfolio,preferences,remote-action-service,scrum-notes,scrum-read-model,sprint-record,status-request,task-status,verification-pull}.ts
├── server/
│   ├── {acting-context,actions,activity,creation,membership,phase-gate-actions,phase-reports,phase-risk-actions,phase-status,portfolio,preferences,remote-actions,sprint-record,status-request-resolution,status-request,task-status,verification-pull}.ts
├── ui/
│   ├── {CreateProjectForm,CreateProjectView,DashboardView,ProjectAdmin,ProjectDetailView,ProjectLifecyclePanel,VerificationPanel}.tsx
│   ├── useStandup.ts
│   └── management/{ManagementDashboard,GanttChart,KanbanBoard,ScrumPanel}.tsx
└── index.ts
```

`DelegationCockpit` belongs to delegation; `PhaseGatePanel` and SDLC evidence/artifact policy belong to delivery. Project creation and portfolio rules remain here, including the durable `deliveryMode` decision and active-code uniqueness work.

### 5.14 `features/retrieval`

```text
features/retrieval/
├── domain/contracts.ts
├── application/
│   ├── ingestion.ts                                # proposed use case and ports
│   └── verdict.ts                                  # pure verdict policy may remain domain
├── infrastructure/
│   ├── source.ts                                   # evidence source adapter
│   └── vector-graph/                               # only when a real adapter is added
└── index.ts
```

`src/lib/verification/types.ts`, `policy.ts`, and pure verdict rules are reviewed for retrieval versus delivery ownership. `ingest.ts` and `source.ts` become application/infrastructure adapters. `rasq-client.ts` is historical external-adapter code: do not expand it or make it a prerequisite for the native Agentic Test Management feature. Native ingestion must preserve provenance, completeness, and fail-closed unknown-status behavior.

### 5.15 `features/telemetry`

```text
features/telemetry/
├── domain/{span-projection,cost-policy}.ts          # pure product projections/policy
├── application/{cost-summary,cockpit}.ts
├── infrastructure/
│   ├── {span-store,cockpit-spans}.ts
│   ├── context.ts                                # RIMORA correlation context
│   ├── semconv.ts                                # RIMORA attribute policy/sanitization
│   └── processors/{gen-ai,token-cost}.ts         # product processors; injected pricing
├── server/{register,deps}.ts                     # composition, not a second provider lifecycle
├── ui/{TraceViewer,SpanWaterfall}.tsx
└── index.ts
```

Only the generic SDK lifecycle moves to `platform/telemetry/provider.ts`. The current provider also contains a DB pricing resolver and a RIMORA processor/SQLite pipeline; those product adapters remain in this feature, with the root `src/instrumentation.ts` acting as the thin composition root. Product pricing, RIMORA correlation attributes, cost processors, cost summaries, cockpit queries, SQLite span storage, and span presentation remain here or in audit. `src/lib/otel/adapter.ts` is a pure projection candidate for `domain/span-projection.ts`; generic OTLP transport and span context belong to the platform.

### 5.16 `features/tooling`

```text
features/tooling/
├── domain/
│   ├── contracts.ts
│   ├── policy.ts
│   └── tool.ts
├── application/
│   ├── registry.ts
│   ├── orchestrator.ts
│   ├── direct-run.ts
│   ├── mcp.ts
│   ├── approvals.ts
│   └── delegation.ts
├── infrastructure/
│   ├── adapters/
│   │   ├── files/{index,operations,read-bounds,search,validation,writes}.ts
│   │   ├── database/{index,reads-input,writes-input}.ts
│   │   ├── github/{branches-contents,issues,pulls-releases,repositories,support}.ts
│   │   ├── jira/{issue-changes,issue-queries-create,issue-type,projects,support,versions}.ts
│   │   ├── google-drive/{authentication,folders-files,moves-permissions,reads,settings,support,transport}.ts
│   │   ├── rimora/                                 # thin external tool adapter; calls feature ports
│   │   ├── cli.ts
│   │   ├── http.ts
│   │   ├── media.ts
│   │   └── media-transport.ts
│   ├── transport/
│   │   ├── http-egress.ts
│   │   ├── net-guard.ts
│   │   └── sidecar/{client,contracts,flags,telemetry,trace-span}.ts
│   ├── persistence/{tool-requests,tool-approval-store,events}.ts
│   ├── access/{github,google-drive,jira,rimora}.ts
│   ├── direct-run-read-model.ts
│   └── database/{access,operations,types}.ts
├── server/{mcp,direct-api,chat-api,deps}.ts
├── ui/ToolsLauncher.tsx
└── index.ts
```

Important split:

- `src/ai/tools/adapters/rimora/**` remains a thin tooling adapter, but project, finance, meeting, knowledge, agent, visitor, and workflow operations call the owning feature's application ports.
- Current `src/features/tooling/infrastructure/rimora-*.ts` files (other than the generic `rimora-access.ts` adapter) that directly implement product writes, read models, types, handoff, or sprint operations move to the owning feature's application/infrastructure layers. They do not all remain in tooling.
- `src/lib/tooling/deepagent/**` is split between delivery and delegation according to graph, checkpoint, continuation, report, and dispatch responsibility.
- MCP transport/auth/server code belongs to tooling infrastructure/server; chat tool-loop orchestration belongs to chat application; generic provider wire adaptation belongs to `platform/ai`.

### 5.17 `features/tour`

```text
features/tour/
├── application/gate.ts
├── infrastructure/gate.ts
├── server/actions.ts
├── ui/{GuestGateForm,TourView}.tsx
└── index.ts
```

Guest identity rules remain in identity/workspace as appropriate; tour owns the guest journey composition.

### 5.18 `features/visual-guide`

```text
features/visual-guide/
├── application/diagrams.ts
├── infrastructure/diagrams.ts
├── server/{actions,deps}.ts
├── ui/
│   ├── MermaidDiagram.tsx
│   ├── MermaidViewerControlPanel.tsx
│   ├── VisualGuideView.tsx
│   └── diagrams.ts
└── index.ts
```

Mermaid browser client/configuration/viewer code belongs here or in `features/workflows/ui` when it is specifically a workflow editor. Pure diagram formatting may be domain code; persistence remains infrastructure.

### 5.19 `features/workflows`

```text
features/workflows/
├── domain/{workflow,template}.ts
├── application/definitions.ts
├── infrastructure/definitions.ts
├── server/{actions,deps}.ts
├── ui/{WorkflowView,workflow-nodes}.tsx
└── index.ts
```

`src/lib/workflow-*` and `workflows.ts` are split into pure template rules, definition use cases, and persistence. The xyflow editor remains a feature UI adapter.

### 5.20 `features/workspace`

```text
features/workspace/
├── domain/{departments,dress-code,floor-plan,office-layout,office-slots,organizations,presence,rooms,visitor}.ts
├── application/{clean-start,seating,settings,visits,office-simulation,schedule}.ts
├── infrastructure/
│   ├── {bootstrap,clean-start,departments,floorplan,office-read-model,organization-units,presence,seating,settings,staff-page-read-models,tour-data,visitor-log,visitors}.ts
│   └── office/{movement,routing,hours}.ts
├── server/{actions,bootstrap,clean-start-actions,clean-start-deps,loaders,seating,settings,visitors}.ts
├── ui/
│   ├── office/{OfficeView,OfficeScene,panels}.tsx
│   ├── office/scene/{renderer,controls,meshes}.ts
│   ├── office/{avatar-mesh,bot-glb}.ts
│   ├── organization/{OrganizationView,OrganizationUnitsPanel,MeetingRoom}.tsx
│   ├── staffing/{StaffingView,DepartmentPlanner,DressCodePlanner}.tsx
│   ├── visitors/{VisitorsView,VisitorActions}.tsx
│   └── guide/GuideView.tsx
└── index.ts
```

Pure office layout and simulation rules belong to domain/application; Three.js renderer and browser motion belong to UI. Enterprise organization and visitor rules stay with workspace unless a separate bounded context is explicitly approved.

## 6. Detailed platform target

```text
platform/
├── ai/
│   ├── index.ts                                   # narrow gateway API
│   ├── gateway.ts
│   ├── provider/{transport,endpoints,text}.ts
│   ├── transforms/{model-gateway,request-shaping}.ts
│   ├── context-prep.ts
│   ├── ports.ts                                   # pure injected audit/context/tool contracts
│   └── tracing/{inference,span-context}.ts
├── telemetry/
│   ├── provider.ts                                # single SDK provider lifecycle
│   ├── instrumentation.ts                         # Node-only registration
│   ├── exporters/otlp.ts                                # generic OTLP transport only
│   └── context.ts                                       # generic span context/ALS only
├── auth/
│   ├── password.ts
│   ├── constant-time.ts
│   └── session-rules.ts                                   # pure liveness/path rules only
├── config/
│   ├── env.ts                                     # typed definitions/validation
│   ├── ai.ts
│   ├── db.ts
│   └── observability.ts
├── db/
│   ├── client.ts
│   ├── migrate.ts
│   ├── database-config.ts
│   ├── process-lock.ts
│   ├── retry-sqlite.ts
│   └── schema/
│       ├── index.ts                               # canonical Drizzle barrel
│       └── {agents,ai-call-spans,audit,chat,common,deepagent,delegation,delivery,employee,finance,identity,knowledge,master-data,meetings,notifications,observability,office,projects,remote-execution,tooling,verification,workflows}.ts
├── http/
│   ├── with-route.ts
│   ├── request-body.ts
│   ├── response.ts
│   └── errors.ts
├── logging/logger.ts
├── actions/{define-action,access}.ts
└── errors/action-error.ts
```

Platform moves and exclusions:

- `src/ai/model/**` moves here only after audit recording, product prompts, and tool contracts are injected ports.
- Split `src/features/telemetry/infrastructure/provider.ts`: only generic SDK lifecycle moves to `platform/telemetry/provider.ts`; its DB pricing resolver, RIMORA processors, and SQLite exporter stay in feature telemetry infrastructure. The root instrumentation entrypoint composes them.
- Split `src/lib/otel/{context,processors,semconv}.ts`: generic span context and OTLP transport may move to platform telemetry; RIMORA correlation context, attribute allow-list/sanitization, cost pricing/processors, and SQLite span storage move to feature telemetry or audit with injected ports. Pure span projection moves to feature telemetry domain.
- `src/lib/db/{process-lock,retry-sqlite}.ts` moves to `platform/db`.
- `src/lib/request-body.ts` and API response/error helpers move to `platform/http`. Do **not** put `api-guard.ts` in platform: it imports `features/identity`, which would reverse the dependency direction. Keep staff/session composition in `features/identity/server/access.ts` and put the NextResponse/JSON 401 mapping in the proposed thin `app/api/helpers/staff-access.ts` adapter.
- `src/platform/db/repositories/ai-call-spans.ts` is product-specific and moves to audit/telemetry infrastructure; it does not remain a generic platform repository.
- `src/platform/db/bootstrap.ts` and `src/platform/db/seed/**` are split: generic migration/bootstrap primitives stay in platform; product seed/backfill modules move to owning feature infrastructure or server composition.
- `platform/config/delegation.ts` and `platform/config/vfs.ts` are feature-specific technical flags. Move them to delegation/delivery infrastructure config unless they are deliberately promoted to cross-cutting platform configuration. The AI trace-span gate in `trace-spans.ts` belongs with audit/telemetry feature configuration unless deliberately promoted to cross-cutting platform configuration. No configuration module may be excluded from env ratchets merely to preserve a metric.
- Platform auth keeps generic primitives only. Split the current `platform/auth/session-rules.ts`: pure session liveness, cookie lifetime, and safe-next-path rules may remain there, while demo-mode gates/refusal wording move to identity policy. The current `credential-rules.ts` contains enterprise/workspace identity policy and moves to `features/identity`; `bootstrap-rules.ts`, `ceo.ts`, `guest-grant.ts`, and `operator-wording.ts` move to identity/employee/workspace according to their owner. Do not treat the whole current auth directory as generic infrastructure.
- Product role/owner/employee policy stays in identity/employee/workspace features. Generic password hashing and constant-time comparison remain in `platform/auth`.

## 7. Detailed `shared` target

```text
shared/
├── result.ts                                      # pure action/result contract
├── model.ts                                       # pure provider/model contracts
├── tooling.ts                                     # pure tool envelope contracts
├── rank.ts                                        # shared rank vocabulary
├── priority.ts                                    # shared priority vocabulary
├── avatar.ts                                      # pure avatar look utilities, if shared
├── management-style.ts                            # retain only if projects and presentation share it
├── meeting.ts                                     # retain only if genuinely cross-feature
├── scrum.ts                                       # retain only if genuinely cross-feature
├── approval-approvers.ts                          # move to approvals unless truly shared
├── remote-execution.ts                            # move to approvals/delivery unless truly shared
└── db-schema-types.ts                             # move to platform/db/schema types unless pure and shared
```

`src/lib/types.ts` is not copied into `shared`. Its contents are distributed as follows:

| Current global type group | Target owner |
| --- | --- |
| Agent, model request, roster, directive types | `features/agents/domain` or `features/agents/application` |
| Project, task, sprint, portfolio, project policy types | `features/projects/domain` or `features/projects/application` |
| Chat message/session/decision types | `features/chat/domain` or `features/chat/application` |
| Employee/workstation types | `features/employee/domain` |
| Finance/budget/revenue types | `features/finance/domain` |
| Meeting/scrum types | `features/meetings/domain` or `features/projects/domain`, based on actual use |
| Workflow/diagram types | `features/workflows/domain` or `features/visual-guide/domain` |
| Tool request/approval envelopes | `features/tooling/domain/contracts.ts` or pure `shared/tooling.ts` |
| Cross-feature staff-page view models | `app/(staff)/page-contracts.ts` |
| Genuinely universal pure result/model/rank/priority contracts | `shared/` |

## 8. Workers, scripts, tests, and repository root

### 8.1 Workers

```text
src/workers/
├── index.ts                                       # combined worker composition root
├── supervisor.ts                                  # lifecycle, backoff, signals, draining
├── meetings/
│   ├── worker.ts                                  # thin process entrypoint
│   ├── pool.ts                                    # process/slot supervision
│   └── config.ts                                  # worker-only configuration
├── delegation/
│   ├── worker.ts
│   └── runner.ts                                  # wiring to delegation application API
└── delivery/
    ├── worker.ts
    └── runner.ts                                  # wiring to delivery application API
```

Worker entrypoints invoke the same application use cases as HTTP/server actions. They do not import legacy `src/lib` implementations or duplicate business rules.

### 8.2 Scripts and operator tools

```text
scripts/
├── architecture/                                  # architecture checks and temporary baselines
├── e2e-server.mjs
├── generate/                                      # asset/code generation entrypoints
├── operator/                                      # QA, seed, backfill, and inspection CLIs
├── register-app-loader.mjs
├── rimora-mcp-loader.mjs
└── ...                                            # thin CLI entrypoints only
```

Existing non-worker operator scripts do not need to move in the first phase. They are classified here so they do not become another business-logic hub. `generate/` and `operator/` are proposed logical groupings, not a requirement to move the current flat scripts during Slice 5. Worker wrappers may remain in `scripts/` only as thin entrypoints while package scripts and Docker copies are updated.

Current worker-script dispositions:

- `scripts/workers-supervisor.mjs` → generic lifecycle in `src/workers/supervisor.ts`; `scripts/workers.mjs` → the combined composition in `src/workers/index.ts`.
- `scripts/meeting-worker.mjs` → `src/workers/meetings/worker.ts` plus `pool.ts`; meeting claim/run/maintenance use cases move to the meetings feature rather than remaining in the script.
- `scripts/project-delegation-worker.mjs` → `src/workers/delegation/worker.ts` and `runner.ts`.
- `scripts/sdlc-deepagent-worker.mjs` currently imports `sdlc-harness/delegation/durable-reports`; assign it to `src/workers/delegation` unless the approved ownership split explicitly puts durable phase review in delivery. Do not choose the destination by filename alone.
- The Dockerfile currently copies MCP/backfill scripts, not these durable worker entrypoints. Compose currently defines sandbox/sidecar profiles, not Node durable-worker services. Slice 5 must update the image copies, package commands, loader resolution, and—if desired—Compose worker services together.

### 8.3 Tests

```text
tests/
├── unit/features/<feature>/...
├── integration/features/<feature>/...
├── contract/
│   ├── ai/
│   ├── tooling/
│   └── http/
├── architecture/
│   ├── boundaries.test.mjs
│   ├── tiers.test.mjs
│   └── ratchets.test.mjs
├── browser/                                       # optional Playwright journeys
└── support/
    ├── db/
    ├── fixtures/
    └── loader helpers
```

This is a proposed target inventory; the current checkout does not contain `tests/`. Local Node/vanilla JavaScript evidence remains the canonical gate. Do not add GitHub Actions as a prerequisite under the stated repository constraints.

### 8.4 Repository root

```text
├── src/
├── tests/                                         # proposed canonical test tree
├── drizzle/                                       # generated migrations
├── scripts/
├── public/
├── sidecar/                                       # separate Python runtime
├── sandbox-worker/                                # separate execution runtime
├── docker/
├── glb/                                           # existing avatar assets; references reviewed before any move
├── docs/architecture/
├── docs/reviews/
├── .dependency-cruiser.cjs
├── .dockerignore
├── .env.example
├── .gitignore
├── eslint.config.mjs
├── playwright.config.ts
├── postcss.config.mjs
├── LICENSE
├── package.json
├── package-lock.json
├── tsconfig.json
├── next.config.ts
├── drizzle.config.ts
├── Dockerfile
└── compose.yaml
```

## 9. Legacy mapping plan

Several legacy files are compatibility forwarders rather than independent implementations—for example `src/lib/ai.ts`, `src/lib/request-options.ts`, `src/lib/rate-limit.ts`, `src/lib/constant-time.ts`, and most of `src/lib/employee/**`. For those files, the target is usually **delete the forwarder after callers migrate**, not create another copied module. The mapping below distinguishes that cleanup from actual logic and adapter moves.

### 9.1 `src/db` and platform DB

| Current | Target / disposition |
| --- | --- |
| `src/db/index.ts` | Temporary forwarder to `platform/db/client.ts`; remove after all imports migrate. |
| `src/db/schema.ts` | Temporary forwarder to `platform/db/schema/index.ts`; remove after all imports migrate. |
| `src/db/seed.ts` | Remove after product seed/backfill callers move to feature composition modules. |
| `src/platform/db/client.ts`, `database-config.ts` | Remain platform DB infrastructure; read through typed config. |
| `src/platform/db/schema/**` | Remain canonical persistence schema during migration; no business rules in table modules. |
| `src/platform/db/repositories/ai-call-spans.ts` | Move to audit/telemetry infrastructure behind a port. |
| `src/platform/db/bootstrap.ts`, `seed/**` | Split generic migration/bootstrap from product seed/backfill; move product modules to feature infrastructure/server composition. |
| `src/lib/db/process-lock.ts`, `retry-sqlite.ts` | Move to `platform/db`; add bounded queue acquisition and deterministic tests. |

### 9.2 AI, audit, telemetry, and provider code

| Current | Target / disposition |
| --- | --- |
| `src/ai/model/provider-transport.ts`, `provider-endpoints.ts`, `provider-text.ts` | `platform/ai/provider/` after extracting shared error/contract types. |
| `src/ai/model/gateway.ts` | `platform/ai/gateway.ts` with injected audit/context/tool ports. |
| `src/ai/model/model-gateway.ts`, `request-shaping.ts` | `platform/ai/transforms/`. |
| `src/ai/model/context-prep.ts` | `platform/ai/context-prep.ts` behind a provider middleware port. |
| `src/features/telemetry/infrastructure/provider.ts` | Split generic SDK lifecycle to `platform/telemetry/provider.ts`; retain the DB pricing resolver and RIMORA processor/SQLite pipeline in feature telemetry infrastructure, composed by root instrumentation. |
| `src/features/telemetry/infrastructure/{span-store,cockpit-spans}.ts` | Remain feature telemetry infrastructure; replace legacy `@/db` imports with platform DB adapters and feature-owned ports, without making platform depend upward on telemetry. |
| `src/ai/tracing/{inference,span-context}.ts` | Generic provider tracing/ALS only in `platform/ai/tracing` or `platform/telemetry`; no DB or audit imports. |
| `src/ai/tracing/{record-trace-span,ai-call-span-bounds}.ts` | Audit application port and pure domain bounds/allow-list rules; no concrete repository import. |
| `src/ai/tracing/ai-call-callback.ts` | Audit infrastructure LangChain callback adapter behind the trace-span port; never platform infrastructure. |
| `src/ai/tracing/with-ai-trace-spans.ts` | Audit server composition for the feature gate and callback session; move `platform/config/trace-spans.ts` with it or to an explicitly cross-cutting config owner. |
| `src/lib/ai-call-format.ts` | Split pure AI-call DTO/redaction/validation rules to audit domain/application; move provider usage extraction to `platform/ai/transforms` so platform never imports audit. |
| `src/lib/ai-call-attempt.ts` | Audit application attempt/input DTO; provider and correlation types come from platform/shared contracts, not `src/lib/types.ts`. |
| `src/lib/ai-call-body-format.ts`, `ai-call-bodies.ts` | Audit infrastructure body-path and filesystem adapters; inject blob/toolspace roots and keep Node filesystem/path details out of audit domain/application. |
| `src/lib/ai-call-spans.ts` | Audit domain pure console projection; OTel span projection remains separately in feature telemetry. |
| `src/lib/ai-calls.ts`, `audit.ts`, `audit-retention.ts` | Audit application rules and audit infrastructure; use platform DB adapters and expose span/body storage through ports. |
| `src/lib/otel/adapter.ts` | Pure span projection in `features/telemetry/domain` if still needed. |
| `src/lib/otel/{context,processors,semconv}.ts` | Split generic span context/OTLP transport to `platform/telemetry`; RIMORA context, attribute sanitization, cost processors, pricing, and SQLite export to feature telemetry/audit with injected ports. |
| `src/lib/provider-request.ts`, `provider-slots.ts` | Provider configuration adapters in `platform/ai` or the owning agents/identity feature, based on whether they configure a bot or call a provider. |
| `src/lib/opencode-models.ts` | Delete the compatibility forwarder after callers use the owning model/provider contracts directly. |

### 9.3 Tooling and AI adapters

| Current | Target / disposition |
| --- | --- |
| `src/ai/tools/{contracts,define-tool,policy,registry,contract-summary}.ts` | Tooling domain contracts/policy and application registry; provider-specific adaptation goes to `platform/ai`. |
| `src/ai/tools/provider-adapters.ts` | `platform/ai` provider adaptation, with tool contracts injected. |
| `src/lib/tooling/ai-adapters.ts`, `tool-contract-summary.ts` | Delete these compatibility forwarders after callers use `platform/ai` provider adaptation or `features/tooling/domain` contract summaries directly. |
| `src/lib/tooling/contracts.ts` | Delete the forwarder after callers use `features/tooling/domain/contracts.ts`; keep the pure contract there. |
| `src/lib/tooling/direct-contract.ts` | `features/tooling/domain/direct-contract.ts`; browser-safe DTOs must not import server-only registry or persistence code. |
| `src/lib/tooling/direct-run.ts` | `features/tooling/application/direct-run.ts`; compose the registry, policy, persistence, and provider ports. |
| `src/lib/tooling/errors.ts` | `features/tooling/domain/errors.ts`; retain bounded, safe error categories and messages. |
| `src/lib/tooling/loop-contract.ts` | Split chat budgets, capability flags, and principal vocabulary into `features/chat/domain`; tool registry envelopes remain in `features/tooling/domain`. |
| `src/lib/tooling/tool-call-inspection.ts` | `features/tooling/infrastructure/inspection.ts`; keep the narrow redacted read model and its persistence behind a port. |
| `src/lib/tooling/cli-format.ts` | Move pure CLI DTO/redaction/formatting to `scripts/operator/tooling/`; execution remains in tooling application use cases. |
| `src/lib/tooling/telegram-config.ts`, `telegram-delivery.ts` | `features/approvals/infrastructure/` for approval-channel configuration and delivery composition; use the notifications channel port rather than duplicating notification policy. |
| `src/lib/tooling/workspace-root.ts` | `features/tooling/infrastructure/workspace-root.ts`; tooling-specific technical path configuration, not platform business policy. |
| `src/ai/tools/adapters/files/**`, `database/**`, `cli.ts`, `http.ts`, `media*.ts` | `features/tooling/infrastructure/adapters/`; generic transport may use `platform/http` or `platform/ai`. |
| `src/ai/tools/adapters/github/**`, `jira/**`, `google-drive/**` | Tooling infrastructure adapters with explicit auth/transport ports. |
| `src/ai/tools/adapters/{github,jira,google-drive,rimora}.ts` | Tooling adapter composition/index modules; keep registration thin and delegate product operations to feature ports. |
| `src/ai/tools/adapters/rimora/**` | Thin tooling adapter/input schemas; product operations call owning feature application ports. |
| `src/ai/tools/adapters/delegation.ts`, `delegation-input.ts` | Thin tooling adapter/input validation; dispatch and fan-out remain in `features/delegation/application`. |
| `src/ai/tools/adapters/vendor-input.ts` | Tooling domain/application input normalization; no infrastructure dependency. |
| `src/features/tooling/infrastructure/{database-access,database-types,database-operations}.ts` | `features/tooling/infrastructure/database/{access,types,operations}.ts`; keep generic persistence adapters behind tooling ports. |
| `src/features/tooling/infrastructure/delegation-authority.ts` | Move product authority rules to `features/delegation` and expose a port to the thin tooling adapter. |
| `src/features/tooling/infrastructure/{github-access,google-drive-access,jira-access,rimora-access}.ts` | `features/tooling/infrastructure/access/{github,google-drive,jira,rimora}.ts`; external credentials/transport only, with product authorization delegated to feature ports. |
| `src/features/tooling/infrastructure/rimora-*.ts` (except `rimora-access.ts`) | Move product writes, read models, DTO/types, project handoff, sprint, and other business operations to agents/projects/finance/meetings/knowledge/workspace/delegation/delivery as appropriate; do not leave duplicate business logic in tooling. |
| `src/lib/tooling/orchestrator.ts`, `persistence.ts`, `policy.ts`, `registry.ts` | Tooling application use cases and infrastructure persistence; extract ports before moving. |
| `src/lib/tooling/mcp-*`, `mcp-server.ts`, `mcp-stdio.ts` | Tooling infrastructure/server MCP adapters. |
| `src/lib/tooling/deepagent/**` | Split between delivery and delegation by graph/checkpoint/continuation/report/dispatch responsibility. |
| `src/lib/tooling/chat-loop.ts`, `chat-tool-gates.ts`, `chat-tool-suggestions.ts` | Split chat orchestration, gate policy, and suggestions between `features/chat/application` and pure contracts in `features/chat/domain` or `features/tooling/domain`; avoid a second chat engine in tooling. |
| `src/lib/tooling/sidecar/**` | Tooling infrastructure transport/sidecar adapter; the Python runtime remains root `sidecar/`. |
| `src/lib/tooling/{csrf,http-egress,net-guard,token}.ts` | Platform HTTP/tooling security adapters according to actual use; no business policy in generic transport. |

### 9.4 Chat, employee, meetings, projects, delegation, and delivery

| Current | Target / disposition |
| --- | --- |
| `src/lib/chat-sessions.ts` | Chat infrastructure for staff session/message persistence; move agent-management re-exports to the agents public API and prompt rules to chat application/domain. |
| `src/lib/chat-actions.ts`, `chat-context.ts`, `chat-feedback*`, `chat-decision*`, `chat-deep-links.ts`, `chat-inline-actions.ts` | Chat domain/application/infrastructure according to pure rule versus persistence/use case. |
| `src/features/employee/infrastructure/chat-sessions.ts` | Remain employee infrastructure: employee account binding and refusal of staff/other-employee thread adoption are employee principal policy, not a shared staff repository. |
| `src/lib/staff-chat-assistant.ts` | `features/chat/application/staff-chat-prompt.ts`. |
| `src/lib/employee-chat-assistant.ts` | `features/employee/application/chat-prompt.ts`. |
| `src/lib/employee/**` | Employee domain/application/infrastructure; remove duplicate forwarders after migration. |
| `src/lib/meeting-*`, `meetings.ts` | Meetings domain/application/infrastructure; worker loops go to `workers/meetings`. |
| `src/lib/project-create.ts`, `projects.ts`, `project-phase-service.ts`, `project-handoff.ts`, `sprint*.ts` | Projects domain/application/infrastructure by aggregate responsibility. |
| `src/lib/project-delegation*`, `delegation-cockpit.ts` | Delegation application/infrastructure; project aggregate rules remain in projects. |
| `src/lib/sdlc.ts`, `sdlc-reports.ts`, `risk.ts` | Delivery domain/application; project-specific phase/status rules remain in projects. |
| `src/lib/sdlc-harness/async/**` | Delivery application for orchestration and infrastructure for durable execution adapters. |
| `src/lib/sdlc-harness/cost/**` | Delivery domain/application for pure estimation/pricing; infrastructure for ledger/persistence. |
| `src/lib/sdlc-harness/cr-graph/**` | Delivery domain/application/infrastructure by contract, planning, and persistence responsibilities. |
| `src/lib/sdlc-harness/delegation/**` | Delegation domain/application/infrastructure; do not duplicate the delivery context. |
| `src/lib/sdlc-harness/gates/**` | Delivery domain/application/infrastructure for gate policy and evidence persistence. |
| `src/lib/sdlc-harness/{artifact-storage,publish-artifact,versioned,virtual-path}.ts` | Delivery infrastructure/application as appropriate. |
| `src/lib/sdlc-harness/composite-backend.ts` | Delivery infrastructure virtual-filesystem adapter; inject knowledge, agents, and workspace ports instead of importing their DB schemas directly. |
| `src/lib/sdlc-harness/model-context.ts` | Delivery application model-context loader; preserve the explicit staff-authored reference and treat workspace content as untrusted data. |
| `src/lib/sdlc-harness/sandbox*.ts` | Delivery infrastructure sandbox adapters; enablement remains conditional on the peer security gates. |
| `src/lib/sdlc-harness/skill-*.ts` | Delivery infrastructure for SDLC synchronization/backfill/pointers; pure skill validation and records remain in knowledge through feature ports. |
| `src/lib/verification/{types,policy,verdict}.ts` | Retrieval or delivery domain according to evidence versus SDLC verdict ownership. |
| `src/lib/verification/{ingest,source}.ts` | Retrieval application/infrastructure with explicit completeness/provenance ports. |
| `src/lib/verification/rasq-client.ts` | Historical external adapter; do not extend as part of this target migration. |

### 9.5 Workspace, identity, UI, and miscellaneous legacy modules

| Current | Target / disposition |
| --- | --- |
| `src/lib/office*.ts`, `bot-*.ts`, `micro-sim.ts`, `office-bot-*.ts` | Workspace domain/application for pure simulation; workspace UI for Three.js/browser motion. |
| `src/lib/schedule.ts`, `office-hours.ts` | Workspace domain/application if workspace-owned; promote to `shared` only after proving cross-feature use. |
| `src/lib/hierarchy.ts` | Remove the rank forwarder after callers use `shared/rank.ts`; move meeting invitation/summon policy to `features/meetings/domain` or application, not workspace by default. |
| `src/lib/enterprise*.ts`, `enterprise-organization.ts` | Workspace/application or identity according to enterprise lifecycle versus authentication ownership. |
| `src/lib/inbox.ts`, `visitor-log.ts`, `presence.ts` | Workspace/notifications application and infrastructure by read/write responsibility. |
| `src/lib/mermaid-*.ts` | Visual-guide/workflows domain or UI; DB diagram persistence in visual-guide infrastructure. |
| `src/lib/workflow*.ts`, `workflows.ts` | Workflows domain/application/infrastructure. |
| `src/lib/theme.ts` | `components/layout/theme.ts`; pure normalization separated from browser storage. |
| `src/proxy.ts` | Keep a thin Next.js entrypoint; move the route allowlist/staff-cookie composition to `app/proxy-policy.ts` and preserve the route matcher. |
| `src/instrumentation.ts` | Keep as the Node-only composition root for workspace bootstrap and telemetry wiring; no feature business logic. |
| `src/lib/auth/**` | Remove forwarding duplicates after identity/platform auth callers migrate. |
| `src/platform/config/{delegation,vfs}.ts` | Move to delegation/delivery infrastructure configuration unless deliberately promoted to a cross-cutting platform flag; do not preserve a metric by misclassifying product config. |
| `src/platform/config/trace-spans.ts` | Move with audit/telemetry feature configuration unless deliberately promoted to cross-cutting platform configuration. |
| `src/platform/auth/{bootstrap-rules,ceo,credential-rules,guest-grant,operator-wording}.ts` | Move product identity, owner-CEO, guest-grant, and workspace credential policy to the owning identity/employee/workspace feature; do not move them as generic platform auth. |
| `src/platform/auth/session-rules.ts` | Split pure session liveness/path rules from demo-mode gates and refusal wording; only the pure primitives remain in `platform/auth`. |
| `src/lib/api-guard.ts` | Split staff/session composition into `features/identity/server/access.ts` and NextResponse/JSON 401 mapping into `app/api/helpers/staff-access.ts`; never place this feature-importing helper in platform. |
| `src/lib/request-body.ts` | `platform/http/request-body.ts`. |
| `src/lib/request-options.ts` | Delete the forwarder after agents infrastructure callers migrate; request-option persistence stays in agents infrastructure. |
| `src/lib/rate-limit.ts` | Delete the forwarder after identity infrastructure callers migrate; rate-limit persistence stays in identity infrastructure. |
| `src/lib/constant-time.ts` | Delete the forwarder after platform auth callers migrate. |
| `src/lib/ai.ts` | Delete the compatibility surface after provider callers use `platform/ai` directly. |
| `src/lib/ai-trace.ts` | Move generic OTel inference tracing to `platform/ai/tracing` or `platform/telemetry`; move provider usage extraction to `platform/ai/transforms`; audit correlation remains a feature-owned port. |
| `src/lib/acting-role.ts`, `agent-swarm.ts` | Identity server composition for acting role; employee infrastructure for swarm mappings. |
| `src/lib/assistant.ts`, `prompt-layers.ts`, `chat-quick-responses.ts` | Chat/employee prompt and quick-response application or UI modules according to audience; no global assistant hub. |
| `src/lib/contexts.ts`, `skills.ts`, `skills-storage.ts`, `skill-records.ts` | Knowledge domain/application/infrastructure for contexts and skills. |
| `src/lib/data.ts` | Split the global read model into owning feature read models; retain only a composition loader in `features/workspace/server/loaders.ts` or `app/(staff)/server/loaders.ts`, with no global DB access. |
| `src/lib/guest-gate.ts`, `hitl/**`, `poc-approval-review.ts` | Identity/tour for guest rules; approvals domain/application/infrastructure for HITL and approval review. |
| `src/lib/management-style.ts`, `management.ts` | Projects domain/application for management policy and presentation metadata; delivery only for SDLC-specific gate behavior. |
| `src/components/<feature>/**` | `features/<feature>/ui/**` using the feature trees above, except for the explicit cross-feature mappings below. |
| `src/components/LiveRefresh.tsx` | `components/ui/LiveRefresh.tsx`; generic browser refresh primitive, not feature business logic. |
| `src/components/office/ChatQuickResponseButtons.tsx`, `ToolsLauncher.tsx` | `features/chat/ui/ChatQuickResponseButtons.tsx` and `features/tooling/ui/ToolsLauncher.tsx` respectively; do not leave them in workspace UI. |
| `src/components/office/scene.ts` | Split into `features/workspace/ui/office/scene/{renderer,controls,meshes}.ts` plus pure workspace helpers; remove the oversized scene hub after callers migrate. |
| `src/components/dashboard/DelegationCockpit.tsx`, `PhaseGatePanel.tsx` | `features/delegation/ui/DelegationCockpit.tsx` and `features/delivery/ui/PhaseGatePanel.tsx` respectively. |
| `src/components/risk/ProjectionPanel.tsx` | `features/delivery/ui/ProjectionPanel.tsx`; delivery projection presentation, not a project dashboard primitive. |
| `src/components/ai-calls/SpanWaterfall.tsx` | `features/telemetry/ui/SpanWaterfall.tsx`. |
| `src/components/ui.tsx` | Generic primitives to `components/ui/`; `BotAvatar` and feature metadata to `features/agents/ui` or the owning feature. |
| `src/components/AppShell.tsx`, `ThemeSwitcher.tsx` | `components/layout/`; staff layout supplies composition and callbacks. |
| `src/components/staff-page-contracts.ts` | `app/(staff)/page-contracts.ts` or split feature props; never a new global `shared` hub. |

## 10. Migration slices and compatibility policy

### Slice 0 — Review and baseline

- Approve the target ownership model and `delivery` decision.
- Record the current dependency graph and file-size baseline.
- Restore/reconcile canonical documentation and test references.
- Fix P1 chat principal isolation and the tools route contract before using chat as the reference slice.

### Slice 1 — Chat vertical slice

1. Extract chat application ports and the chat-turn use case.
2. Move scoped session/message adapters into `features/chat/infrastructure`.
3. Make staff and employee chat API handlers thin.
4. Move staff chat UI into `features/chat/ui`; keep employee UI in `features/employee/ui`.
5. Add cross-principal and route-contract tests.
6. Remove the corresponding legacy edges only after callers migrate.

### Slice 2 — Projects, delegation, and delivery

1. Resolve project `deliveryMode` persistence and active-code uniqueness with migrations.
2. Extract project application ports and repositories.
3. Split SDLC harness modules into delivery/delegation/projects by responsibility.
4. Add transaction, concurrency, queue-disabled/failure, and evidence-completeness tests.

### Slice 3 — AI, tooling, telemetry, and platform

1. Inject audit, pricing, prompt, and tool ports into `platform/ai`.
2. Split tooling domain/application/infrastructure/server and move product operations to owning features.
3. Move SDK telemetry setup to `platform/telemetry` and product read models to feature telemetry/audit.
4. Move generic HTTP/config/logging helpers to platform modules.
5. Verify provider contracts, redaction, streaming limits, and production dependencies. If runtime telemetry imports the OTel SDK packages, move `@opentelemetry/sdk-trace-base` and `@opentelemetry/sdk-trace-node` from `devDependencies` to `dependencies` and verify the production image.

### Slice 4 — UI and shared contracts

1. Split `components/ui.tsx` into generic primitives and feature-owned components.
2. Move feature component directories into feature `ui` trees.
3. Move cross-feature page view models to `app/(staff)/page-contracts.ts` or split them.
4. Reduce `src/lib/types.ts` and `shared` to owned, pure contracts.
5. Extract oversized components without changing route behavior.

### Slice 5 — Workers and runtime packaging

1. Move worker composition roots to `src/workers`.
2. Update package scripts, Node loader documentation, Dockerfile copies, and Compose commands/services as applicable; include the durable worker entrypoints that the current image does not copy.
3. Test one-shot/watch modes, supervisor draining, and production-image startup.
4. Remove obsolete worker wrappers only after runtime verification.

### Slice 6 — Retire compatibility

- Remove `@/db`, `@/db/schema`, `@/db/seed`, and `@/lib` forwarders only when no callers remain.
- Delete resolved legacy baseline entries and lower size ceilings.
- Keep new architecture violations as errors; never create a new baseline to make a migration pass.

## 11. Manual approval checklist

- [ ] Every current `src/lib` module has a named destination or an explicit retirement decision.
- [ ] Every current `src/components/<feature>` directory has a feature UI destination.
- [ ] `BotAvatar` and feature-specific metadata are not incorrectly placed in generic UI.
- [ ] `app/(staff)/page-contracts.ts` is acceptable for cross-feature page view models.
- [ ] `features/delivery` is approved, or its split between projects and delegation is recorded.
- [ ] RIMORA product tool operations no longer duplicate feature writes in tooling.
- [ ] `platform/ai` and `platform/telemetry` have no feature/audit imports.
- [ ] Platform DB contains generic infrastructure only; product seed/repository policy has moved.
- [ ] Worker entrypoints and production packaging are included in the plan.
- [ ] Compatibility forwarders have an owner and removal condition.
- [ ] No route URL or public response contract is intentionally changed without a separate contract review.

**Next step after approval:** implement Slice 1 only, with before/after dependency reports and focused tests. No source reorganization is included in this document.
