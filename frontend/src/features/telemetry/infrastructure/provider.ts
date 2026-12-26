import "server-only";
import { trace } from "@opentelemetry/api";
import { and, desc, eq, gt, isNull, lte, or } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { registerOtelProvider } from "@/platform/telemetry/provider";
import { GenAiSpanProcessor, TokenCostExporter, type PricingResolver } from "./processors";
import { SqliteSpanExporter } from "./span-store";

/**
 * D1+D2 single provider (adapted): ADR-0030 registers via `@vercel/otel`, which is
 * not a dependency of this repo and whose auto-instrumentation would create spans the
 * draft seam deliberately avoids (framework auto-instrumentation is out of scope in the
 * README telemetry section). Instead, `instrumentation.ts` calls this once at Node
 * server start. Idempotence is structural: the module/global guard runs once per
 * process, and `trace.setGlobalTracerProvider` returning `false` (a provider is
 * already registered by someone else) means we log and stand down — never a second SDK.
 *
 * Pipeline (ADR-0030 §3.2): GenAiSpanProcessor -> TokenCostExporter -> SqliteSpanExporter
 * behind a BatchSpanProcessor. Provider-issued spans land in `otel_spans`; the audit
 * ledger (`ai_calls`) remains the authoritative telemetry system of record.
 *
 * WP3 split: the generic SDK lifecycle (provider construction, once-guard,
 * batching) lives in `platform/telemetry/provider`; this module is the
 * RIMORA assembly — product processors, the SQLite exporter, and the
 * DB-backed pricing resolver — passed into it.
 */

const PROVIDER_ALIASES: Record<string, string> = {
  "gcp.gen_ai": "google",
  google: "google",
  openai: "openai",
  anthropic: "anthropic",
  opencode: "opencode",
};

/** DB pricing resolver over the staff-maintained `model_pricing` table (Phase 3E). */
export const dbPricingResolver: PricingResolver = async (provider, modelId) => {
  const pricingProvider = PROVIDER_ALIASES[provider] ?? provider;
  const now = new Date();
  const rows = await db.select().from(s.modelPricing)
    .where(and(
      eq(s.modelPricing.provider, pricingProvider),
      eq(s.modelPricing.modelId, modelId),
      lte(s.modelPricing.effectiveFrom, now),
      or(isNull(s.modelPricing.effectiveTo), gt(s.modelPricing.effectiveTo, now)),
    ))
    .orderBy(desc(s.modelPricing.effectiveFrom))
    .limit(1);
  const row = rows[0];
  return row ? { id: row.id, inputPerMillionMinor: row.inputPerMillionMinor, outputPerMillionMinor: row.outputPerMillionMinor, currency: row.currency } : null;
};

export function registerRimoraOtel(): { registered: boolean; providerInstanceId: string | null } {
  return registerOtelProvider({
    serviceName: "rimora-bff",
    serviceNamespace: "rimora",
    spanProcessors: [new GenAiSpanProcessor()],
    exporter: new TokenCostExporter(new SqliteSpanExporter(), dbPricingResolver),
    batch: { scheduledDelayMillis: 1000, maxExportBatchSize: 256 },
  });
}

export function getRimoraTracer(name = "rimora") {
  return trace.getTracer(name);
}
