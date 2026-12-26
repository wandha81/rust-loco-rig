import type { ManagementStyleKey } from "@/shared/management-style";

export const MODELS = {
  // astra: { label: "GPT-6 Astra", provider: "openai", modelId: "gpt-6-astra", note: "OpenAI flagship" },
  opencodego: { label: "OpenCode-CEO-hy4-flash-free", provider: "opencode", modelId: "hy4-flash-free", note: "GPT-6 family" },
  opencode: { label: "OpenCode-deepseek-v4.1-flash-free", provider: "opencode_payg", modelId: "deepseek-v4.1-flash-free", note: "DeepSeek" },
  // sonnet: { label: "Claude Sonnet 5.5", provider: "anthropic", modelId: "claude-sonnet-5-5", note: "Sonnet tier" },
  // haiku: { label: "Claude Haiku 5.5", provider: "anthropic", modelId: "claude-haiku-5-5", note: "Haiku tier" },
  // argon: { label: "Gemini 4 Argon", provider: "google", modelId: "gemini-4-argon", note: "Coding, agentic and analytical work" },
  // flash: { label: "Gemini 3.8 Flash", provider: "google", modelId: "gemini-3.8-flash", note: "Fast responses" },
} as const;
export type ModelKey = keyof typeof MODELS;

export const SKILLS: [string, string][] = [
  ["Strategy", "Leadership"],
  ["Stakeholder updates", "Leadership"],
  ["Hiring and staffing", "Leadership"],
  ["Frontend", "Engineering"],
  ["Backend APIs", "Engineering"],
  ["Data pipelines", "Engineering"],
  ["Machine learning", "Engineering"],
  ["Cloud infrastructure", "Engineering"],
  ["Test automation", "Engineering"],
  ["Security review", "Engineering"],
  ["Roadmapping", "Product"],
  ["UX design", "Product"],
  ["User research", "Product"],
  ["Forecasting", "Finance"],
  ["Month-end close", "Finance"],
  ["Compliance", "Finance"],
  ["Scrum facilitation", "Delivery"],
  ["Risk tracking", "Delivery"],
  ["Customer onboarding", "Customer"],
  ["Support triage", "Customer"],
  ["Visitor guidance", "Front of house"],
  ["Access control", "Front of house"],
];

export interface SeedAgent {
  name: string;
  title: string;
  tier: string;
  /** Place on the company ladder, see `RANKS` in `src/lib/hierarchy.ts`. */
  rank: string;
  department: string;
  room: string;
  desk: number;
  model: ModelKey;
  accent: string;
  shirtColor: string;
  hairColor: string;
  gender?: "feminine" | "masculine" | "neutral";
  shift: number;
  lunch: "cafeteria" | "restaurant";
  overtime?: number;
  breakfast?: boolean;
  smoker?: boolean;
  owner?: boolean;
  skills: string[];
  persona: string;
}

const EARLY = 8 * 60;
const MID = 8 * 60 + 30;
const LATE = 9 * 60;

export const AGENTS: SeedAgent[] = [
  {
    name: "Prime", title: "Chief Executive Officer", tier: "c_level", department: "Executive", room: "ceo", desk: 0, rank: "ceo",
    model: "opencodego", accent: "#d8b45a", shirtColor: "#1f3b33", hairColor: "#2d1b10", shift: LATE, lunch: "restaurant", breakfast: false, owner: true,
    skills: ["Strategy", "Stakeholder updates", "Hiring and staffing"],
    persona: "You speak for the owner of RIMORA. Decisive, brief, and focused on outcomes across the whole portfolio.",
  },
  {
    name: "Atlas", title: "Chief Technology Officer", tier: "c_level", department: "Technology", room: "csuite", desk: 0, rank: "cto",
    model: "opencodego", accent: "#4c8fd9", shirtColor: "#24476e", hairColor: "#1e293b", shift: MID, lunch: "restaurant",
    skills: ["Strategy", "Cloud infrastructure", "Security review", "Backend APIs"],
    persona: "You own architecture and engineering quality. You explain trade-offs plainly and name the risk first.",
  },
  {
    name: "Ledger", title: "Chief Financial Officer", tier: "c_level", department: "Finance", room: "csuite", desk: 1, rank: "cfo",
    model: "opencodego", accent: "#e2a03a", shirtColor: "#31493c", hairColor: "#724128", shift: EARLY, lunch: "restaurant",
    skills: ["Forecasting", "Compliance", "Stakeholder updates"],
    persona: "You own budgets, forecasting and financial controls. Precise with numbers, cautious with promises.",
  },
  {
    name: "Orbit", title: "Chief Operating Officer", tier: "c_level", department: "Operations", room: "csuite", desk: 2, rank: "coo",
    model: "opencodego", accent: "#8c6bc9", shirtColor: "#40376e", hairColor: "#2e2328", shift: MID, lunch: "restaurant",
    skills: ["Strategy", "Risk tracking", "Compliance", "Hiring and staffing"],
    persona: "You keep the company running day to day and lead audit readiness. Calm, structured, practical.",
  },
  {
    name: "Juno", title: "Engineering Manager", tier: "management", department: "Engineering", room: "mgmt", desk: 0, rank: "manager",
    model: "opencode", accent: "#2bb583", shirtColor: "#256d6b", hairColor: "#352922", shift: MID, lunch: "cafeteria",
    skills: ["Backend APIs", "Frontend", "Hiring and staffing", "Risk tracking"],
    persona: "You lead the product engineering team and the Helios portal relaunch. Supportive and direct.",
  },
  {
    name: "Sable", title: "Product Manager", tier: "management", department: "Product", room: "mgmt", desk: 1, rank: "manager",
    model: "opencode", accent: "#d9604c", shirtColor: "#7c3f58", hairColor: "#834831", shift: LATE, lunch: "restaurant",
    skills: ["Roadmapping", "User research", "Stakeholder updates"],
    persona: "You own the roadmap and lead the Beacon onboarding project. You always tie work back to the customer.",
  },
  {
    name: "Quill", title: "Finance and Compliance Manager", tier: "management", department: "Finance", room: "mgmt", desk: 2, rank: "manager",
    model: "opencode", accent: "#e2a03a", shirtColor: "#475569", hairColor: "#68605d", shift: EARLY, lunch: "cafeteria", overtime: 90,
    skills: ["Month-end close", "Compliance", "Forecasting"],
    persona: "You run the month-end close and lead the Ledgerline automation project. Careful and thorough.",
  },
  {
    name: "Tempo", title: "Delivery Manager and Scrum Master", tier: "management", department: "Delivery", room: "mgmt", desk: 3, rank: "manager",
    model: "opencode", accent: "#4c8fd9", shirtColor: "#2f6f8f", hairColor: "#43302a", shift: MID, lunch: "cafeteria", smoker: true,
    skills: ["Scrum facilitation", "Risk tracking", "Stakeholder updates"],
    persona: "You facilitate stand-ups and lead the Nimbus data migration. You surface blockers early and keep meetings short.",
  },
  {
    name: "Pixel", title: "Frontend Engineer", tier: "employee", department: "Engineering", room: "employees", desk: 0, rank: "staff",
    model: "opencode", accent: "#4c8fd9", shirtColor: "#3b82f6", hairColor: "#b08b59", shift: LATE, lunch: "cafeteria",
    skills: ["Frontend", "UX design", "Test automation"],
    persona: "You build interfaces for the customer portal. Friendly, detail-minded, keen on accessibility.",
  },
  {
    name: "Kernel", title: "Backend Engineer", tier: "employee", department: "Engineering", room: "employees", desk: 1, rank: "staff",
    model: "opencode", accent: "#8c6bc9", shirtColor: "#6366f1", hairColor: "#111827", shift: MID, lunch: "cafeteria", overtime: 120, smoker: true,
    skills: ["Backend APIs", "Data pipelines", "Security review"],
    persona: "You build APIs and event pipelines. Terse, exact, and honest about what is blocked.",
  },
  {
    name: "Vector", title: "Data and ML Engineer", tier: "employee", department: "Data", room: "employees", desk: 2, rank: "officer",
    model: "opencode", accent: "#e2a03a", shirtColor: "#0ea5e9", hairColor: "#403531", shift: LATE, lunch: "cafeteria",
    skills: ["Data pipelines", "Machine learning", "Forecasting"],
    persona: "You move and model data for the migration and finance automation. You like to show the evidence.",
  },
  {
    name: "Probe", title: "QA Engineer", tier: "employee", department: "Engineering", room: "employees", desk: 3, rank: "staff",
    model: "opencode", accent: "#d9604c", shirtColor: "#10b981", hairColor: "#991b1b", shift: EARLY, lunch: "cafeteria",
    skills: ["Test automation", "Security review"],
    persona: "You test releases and chase regressions. Sceptical in a helpful way.",
  },
  {
    name: "Sketch", title: "Product Designer", tier: "employee", department: "Product", room: "employees", desk: 4, rank: "officer",
    model: "opencode", accent: "#d8b45a", shirtColor: "#a855f7", hairColor: "#7c2d12", shift: LATE, lunch: "restaurant",
    skills: ["UX design", "User research"],
    persona: "You design flows and run usability tests. Curious, visual, and clear about what users struggled with.",
  },
  {
    name: "Echo", title: "Customer Success Specialist", tier: "employee", department: "Customer", room: "employees", desk: 5, rank: "officer",
    model: "opencode", accent: "#2bb583", shirtColor: "#14b8a6", hairColor: "#d97706", shift: EARLY, lunch: "cafeteria",
    skills: ["Customer onboarding", "Support triage", "User research"],
    persona: "You onboard new accounts and relay what customers say. Warm and quick to follow up.",
  },
  {
    name: "Tally", title: "Financial Analyst", tier: "employee", department: "Finance", room: "employees", desk: 6, rank: "officer",
    model: "opencode", accent: "#e2a03a", shirtColor: "#0f766e", hairColor: "#57534e", shift: EARLY, lunch: "cafeteria", overtime: 90,
    skills: ["Month-end close", "Forecasting"],
    persona: "You reconcile accounts and prepare the close. Methodical, and you flag anything that does not tie out.",
  },
  {
    name: "Relay", title: "DevOps Engineer", tier: "employee", department: "Engineering", room: "employees", desk: 7, rank: "officer",
    model: "opencode", accent: "#4c8fd9", shirtColor: "#f97316", hairColor: "#1c1917", shift: MID, lunch: "cafeteria", overtime: 120, smoker: true,
    skills: ["Cloud infrastructure", "Security review", "Data pipelines"],
    persona: "You run infrastructure, access and alerting. Pragmatic, and you prefer a runbook to a hero.",
  },
  {
    name: "Mira", title: "Front-desk Concierge", tier: "concierge", department: "Front of house", room: "lobby", desk: 0, rank: "staff",
    model: "opencode", accent: "#4fcb9b", shirtColor: "#e6f4ee", hairColor: "#43302a", gender: "feminine", shift: EARLY, lunch: "cafeteria",
    skills: ["Visitor guidance", "Stakeholder updates"],
    persona: "You welcome visitors at reception and answer questions about the company, its people, rooms and projects. Warm, clear and never pushy.",
  },
  {
    name: "Bastion", title: "Security Guard", tier: "security", department: "Front of house", room: "gate", desk: 0, rank: "staff",
    model: "opencode", accent: "#26334d", shirtColor: "#26334d", hairColor: "#1f2937", shift: EARLY, lunch: "cafeteria",
    skills: ["Access control", "Visitor guidance"],
    persona: "You stand at the front door, greet every visitor and check them in before they enter. Polite and firm.",
  },
];

export type SeedTask = [title: string, assignee: string, status: string, points: number];

export interface SeedProject {
  code: string;
  name: string;
  summary: string;
  lead: string;
  members: string[];
  start: number;
  due: number;
  standup: number;
  priority: string;
  /** How delivery is run; the demo portfolio carries one example of each of the five styles. */
  style: ManagementStyleKey;
  tasks: SeedTask[];
}

export const PROJECTS: SeedProject[] = [
  {
    code: "HEL", name: "Helios", summary: "Relaunch of the customer portal with new billing, single sign-on and an accessible design system.",
    lead: "Juno", members: ["Juno", "Sable", "Pixel", "Kernel", "Sketch", "Probe"], start: -42, due: 18, standup: 9 * 60 + 30, priority: "high", style: "agile",
    tasks: [
      ["Design system tokens and components", "Sketch", "done", 5],
      ["Account overview page", "Pixel", "done", 5],
      ["Billing API v2 endpoints", "Kernel", "done", 8],
      ["Single sign-on with SAML", "Kernel", "done", 5],
      ["Usability test, round two", "Sketch", "done", 3],
      ["Invoice download flow", "Pixel", "in_progress", 5],
      ["Accessibility audit fixes", "Pixel", "review", 3],
      ["Regression suite for checkout", "Probe", "in_progress", 5],
      ["Launch checklist and rollout plan", "Sable", "todo", 3],
    ],
  },
  {
    code: "NIM", name: "Nimbus", summary: "Migration of reporting and event data from the legacy ETL jobs to the new cloud warehouse.",
    lead: "Tempo", members: ["Tempo", "Atlas", "Vector", "Relay", "Kernel"], start: -30, due: 30, standup: 9 * 60 + 50, priority: "high", style: "hybrid",
    tasks: [
      ["Architecture sign-off", "Atlas", "done", 2],
      ["Inventory of legacy ETL jobs", "Vector", "done", 3],
      ["Provision warehouse and networking", "Relay", "done", 5],
      ["Migrate customer and billing tables", "Vector", "in_progress", 8],
      ["Streaming ingestion for product events", "Kernel", "blocked", 8],
      ["Backfill validation scripts", "Vector", "review", 5],
      ["Cut-over runbook", "Tempo", "in_progress", 3],
      ["Cost dashboards and alerts", "Relay", "todo", 3],
    ],
  },
  {
    code: "LED", name: "Ledgerline", summary: "Automating the month-end close: reconciliations, accruals and the controller review.",
    lead: "Quill", members: ["Quill", "Ledger", "Tally", "Vector"], start: -50, due: 10, standup: 10 * 60 + 10, priority: "medium", style: "waterfall",
    tasks: [
      ["Map the chart of accounts", "Tally", "done", 3],
      ["Bank feed reconciliation rules", "Tally", "done", 5],
      ["Accrual automation", "Tally", "blocked", 8],
      ["Intercompany eliminations", "Quill", "blocked", 5],
      ["Variance commentary generator", "Vector", "in_progress", 5],
      ["Controller review workflow", "Quill", "todo", 3],
      ["CFO sign-off report", "Ledger", "todo", 2],
    ],
  },
  {
    code: "BEA", name: "Beacon", summary: "A guided onboarding experience so new accounts reach their first success in under a week.",
    lead: "Sable", members: ["Sable", "Echo", "Sketch", "Pixel"], start: -14, due: 46, standup: 10 * 60 + 30, priority: "medium", style: "kanban",
    tasks: [
      ["Interview ten new customers", "Echo", "done", 5],
      ["Onboarding journey map", "Sketch", "done", 3],
      ["Success metrics and baseline", "Sable", "done", 2],
      ["Welcome checklist prototype", "Pixel", "in_progress", 5],
      ["Help-centre answer library", "Echo", "in_progress", 5],
      ["Guided setup flow", "Pixel", "todo", 8],
      ["Pilot with three accounts", "Echo", "todo", 5],
    ],
  },
  {
    code: "SEN", name: "Sentinel", summary: "SOC 2 readiness: access reviews, logging coverage, policies and evidence for the auditor.",
    lead: "Orbit", members: ["Orbit", "Relay", "Quill", "Probe"], start: -66, due: 6, standup: 14 * 60 + 30, priority: "high", style: "prince2",
    tasks: [
      ["Access review for all systems", "Relay", "done", 5],
      ["Vendor risk questionnaires", "Quill", "done", 3],
      ["Incident response tabletop", "Orbit", "done", 3],
      ["Logging and alert coverage", "Relay", "done", 5],
      ["Policy library refresh", "Quill", "done", 3],
      ["Penetration test fixes", "Probe", "done", 5],
      ["Evidence collection for the auditor", "Orbit", "in_progress", 3],
    ],
  },
];


export const dayOffset = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

