import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { ModelHeader } from "@/shared/db-schema-types";
import { autoIncrementId, currentTimestampMs } from "./common";
import { departments } from "./master-data";

export const aiModels = sqliteTable("ai_models", {
  id: autoIncrementId(),
  label: text("label").notNull(),
  provider: text("provider").notNull(), // openai | anthropic | google | opencode | opencode_payg
  // Provider API root without the route suffix (e.g. https://api.openai.com/v1).
  baseUrl: text("base_url").notNull().default(""),
  // Optional OpenAI-compatible protocol selector; null keeps the Chat Completions default.
  apiType: text("api_type"),
  modelId: text("model_id").notNull(),
  note: text("note").notNull().default(""),
  // Environment variable slot holding this model's API key, e.g. OPENCODE_API_KEY_2.
  // Null means the provider's primary slot. Secrets are never stored in the database.
  keySlot: text("key_slot"),
  // Custom request headers (name / mode / prefix / value). JSON so a model can carry several.
  headers: text("headers", { mode: "json" }).$type<ModelHeader[]>().notNull().default([]),
  // Per-model User-Agent override; empty falls back to the workspace default.
  userAgent: text("user_agent").notNull().default(""),
  createdAt: currentTimestampMs("created_at"),
});

export const agents = sqliteTable("agents", {
  id: autoIncrementId(),
  name: text("name").notNull(),
  title: text("title").notNull(),
  tier: text("tier").notNull(), // c_level | management | employee | concierge | security
  // Place on the company ladder: ceo | cfo | cto | director | vp | gm | manager | officer | staff
  rank: text("rank").notNull().default("staff"),
  // Denormalized department name kept as the display text; `department_id` below
  // anchors the row to the `departments` master (nullable for unassigned staff).
  department: text("department").notNull().default(""),
  departmentId: integer("department_id").references(() => departments.id, { onDelete: "set null" }),
  room: text("room").notNull(), // home room key in the office plan
  deskIndex: integer("desk_index").notNull().default(0),
  modelId: integer("model_id").references(() => aiModels.id, { onDelete: "set null" }),
  persona: text("persona").notNull().default(""),
  gender: text("gender").notNull().default("neutral"),
  avatar: text("avatar").notNull().default(""),
  accent: text("accent").notNull().default("#4fcb9b"),
  shirtColor: text("shirt_color").notNull().default("#3b82f6"),
  hairColor: text("hair_color").notNull().default("#352922"),
  isOwner: integer("is_owner", { mode: "boolean" }).notNull().default(false),
  /** Soft-retired staff remain available to historical records but are excluded from the live roster. */
  isRetired: integer("is_retired", { mode: "boolean" }).notNull().default(false),
  // Working day, in minutes from midnight. 540 working minutes + 60 break minutes by default.
  shiftStartMin: integer("shift_start_min").notNull().default(540),
  breakStartMin: integer("break_start_min").notNull().default(780),
  workMinutes: integer("work_minutes").notNull().default(540),
  breakMinutes: integer("break_minutes").notNull().default(60),
  overtimeMinutes: integer("overtime_minutes").notNull().default(0),
  lunchVenue: text("lunch_venue").notNull().default("cafeteria"), // cafeteria | restaurant
  breakfast: integer("breakfast", { mode: "boolean" }).notNull().default(true),
  smoker: integer("smoker", { mode: "boolean" }).notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
});

/**
 * Phase 3E: staff-maintained model pricing (plan §3.4 D4 Option A, issue #23).
 * Models never set prices; a missing or unexpired-out row means cost is `unknown`,
 * never a guess. Money is integer minor units per 1M tokens (IDR whole rupiah, same
 * rule as `project_budgets`/`finance_entries`). `effective_to` NULL means the price
 * never expires — the `isExpired` semantics of `sdlc-harness/gates/ledger.ts`.
 */
export const modelPricing = sqliteTable(
  "model_pricing",
  {
    id: autoIncrementId(),
    provider: text("provider").notNull(), // openai | anthropic | google | opencode | opencode_payg
    modelId: text("model_id").notNull(),
    currency: text("currency").notNull().default("IDR"),
    /** Price per 1M input tokens, integer minor units. */
    inputPerMillionMinor: integer("input_per_million_minor").notNull(),
    /** Price per 1M output tokens, integer minor units. */
    outputPerMillionMinor: integer("output_per_million_minor").notNull(),
    effectiveFrom: integer("effective_from", { mode: "timestamp_ms" }).notNull(),
    /** NULL = never expires (inclusive expiry boundary at equality, per `isExpired`). */
    effectiveTo: integer("effective_to", { mode: "timestamp_ms" }),
    /** Where the number came from (vendor page, invoice, staff note) — free text, staff-owned. */
    sourceLabel: text("source_label").notNull().default(""),
    createdById: integer("created_by_id").references(() => agents.id, { onDelete: "set null" }),
    createdAt: currentTimestampMs("created_at"),
  },
  (t) => [index("model_pricing_model_idx").on(t.provider, t.modelId)],
);
