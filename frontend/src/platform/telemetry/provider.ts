import { trace } from "@opentelemetry/api";
import { BatchSpanProcessor, type SpanExporter, type SpanProcessor } from "@opentelemetry/sdk-trace-base";
import { NodeTracerProvider as NodeProvider } from "@opentelemetry/sdk-trace-node";
import { resourceFromAttributes } from "@opentelemetry/resources";

import { createLogger } from "@/platform/logging/logger";

const serverLog = createLogger("platform.telemetry.provider");
/**
 * Generic OpenTelemetry SDK lifecycle (WP3 platform seam).
 *
 * This module owns ONLY the mechanics: building one NodeTracerProvider,
 * installing it as the global provider exactly once per process, and the
 * batching/export plumbing defaults. It knows nothing about RIMORA product
 * semantics — correlation attributes, cost policy, pricing, and span storage
 * are supplied by the owning feature (`features/telemetry`) as processors
 * and an exporter. Platform code must never import features (architecture
 * rule `platform-not-up`); the feature assembles its pipeline and calls
 * `registerOtelProvider` once at startup.
 */

export interface OtelProviderOptions {
  /** `service.name` resource attribute. */
  serviceName: string;
  /** Optional `service.namespace` resource attribute. */
  serviceNamespace?: string;
  /** Synchronous processors installed on the provider (in order). */
  spanProcessors?: SpanProcessor[];
  /** Exporter behind the batch processor (the pipeline's authoritative sink). */
  exporter: SpanExporter;
  /** Batch processor tuning; defaults match the previous in-feature provider. */
  batch?: { scheduledDelayMillis?: number; maxExportBatchSize?: number };
  /** Log prefix for the registration/stand-down lines. */
  logPrefix?: string;
}

export interface OtelRegistration {
  registered: boolean;
  providerInstanceId: string | null;
}

const GLOBAL_KEY = Symbol.for("rimora.otel.registered");
type GlobalWithOtel = typeof globalThis & { [GLOBAL_KEY]?: boolean };

let providerInstanceId: string | null = null;

/**
 * Register the single global tracer provider. Idempotent per process: a
 * second call in the same process stands down, and if another owner already
 * installed the global provider (`setGlobalTracerProvider` returns false)
 * we log and stand down — never a second SDK.
 */
export function registerOtelProvider(options: OtelProviderOptions): OtelRegistration {
  const logPrefix = options.logPrefix ?? "[rimora-otel]";
  const globalRef = globalThis as GlobalWithOtel;
  if (globalRef[GLOBAL_KEY]) return { registered: false, providerInstanceId };
  globalRef[GLOBAL_KEY] = true;

  const provider = new NodeProvider({
    resource: resourceFromAttributes({
      "service.name": options.serviceName,
      ...(options.serviceNamespace ? { "service.namespace": options.serviceNamespace } : {}),
    }),
    spanProcessors: [
      ...(options.spanProcessors ?? []),
      new BatchSpanProcessor(options.exporter, {
        scheduledDelayMillis: options.batch?.scheduledDelayMillis ?? 1000,
        maxExportBatchSize: options.batch?.maxExportBatchSize ?? 256,
      }),
    ],
  });
  const installed = trace.setGlobalTracerProvider(provider);
  if (!installed) {
    serverLog.info("global_tracer_provider_already_registered_standing_down_sing", { detail: `${logPrefix} global tracer provider already registered; standing down (single-provider rule)` });
    return { registered: false, providerInstanceId: null };
  }
  providerInstanceId = `${options.serviceName}:${process.pid}`;
  serverLog.info("single_provider_registered", { detail: `${logPrefix} single provider registered (${providerInstanceId})` });
  return { registered: true, providerInstanceId };
}
