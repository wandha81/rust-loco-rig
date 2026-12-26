import { NextResponse } from "next/server";
import { createLogger } from "@/platform/logging/logger";
import { staffApiAccess } from "@/app/api/helpers/staff-access";
import { readBoundedRequestText, RequestBodyTooLarge } from "@/platform/http/request-body";
import { boundDirectResult, parseDirectRunBody } from "@/features/tooling/domain/direct-contract";
import { directToolsFor, runDirectTool } from "@/features/tooling/infrastructure/direct-run";

export const dynamic = "force-dynamic";

const log = createLogger("tools.route");

/**
 * The CEO tools console behind the office panel's dropdown.
 *
 * Both handlers are staff-session guarded and then resolve the acting bot from the live workspace:
 * the browser may name a bot, but only the owner-CEO is ever served a tool list or allowed to run
 * one. Nothing here accepts an identity, a source, a session or an idempotency key from the client.
 */
export async function GET(req: Request) {
  const gate = await staffApiAccess();
  if (!gate.ok) return gate.response;
  const url = new URL(req.url);
  const agentId = Number(url.searchParams.get("agentId"));
  if (!Number.isInteger(agentId)) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  try {
    const list = await directToolsFor(agentId);
    if (!list.ok) {
      return NextResponse.json({ error: list.error }, { status: 403 });
    }
    return NextResponse.json({ tools: list.tools, notice: list.notice });
  } catch (err) {
    log.error("direct_tool_list_failed", { error: err });
    return NextResponse.json({ error: "The tool list could not be loaded." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const gate = await staffApiAccess();
  if (!gate.ok) return gate.response;
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readBoundedRequestText(req, 16_384));
  } catch (error) {
    if (error instanceof RequestBodyTooLarge) {
      return NextResponse.json({ error: "Request too large." }, { status: 413 });
    }
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const body = parseDirectRunBody(parsed);
  if (!body) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  const agentId = Number(body.agentId);
  const toolName = typeof body.toolName === "string" ? body.toolName : "";
  const toolVersion = Number(body.toolVersion ?? 1);
  const toolArguments = body.arguments;

  if (!Number.isInteger(agentId) || !toolName) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (toolArguments !== undefined && (typeof toolArguments !== "object" || toolArguments === null || Array.isArray(toolArguments))) {
    return NextResponse.json({ error: "Tool arguments must be a JSON object." }, { status: 400 });
  }
  if (!Number.isSafeInteger(toolVersion) || toolVersion < 1) {
    return NextResponse.json({ error: "Invalid tool version." }, { status: 400 });
  }

  try {
    const outcome = await runDirectTool({ agentId, toolName, toolVersion, arguments: toolArguments ?? {} });
    // A refusal is an authorization answer and bad arguments are the caller's own; a tool that was
    // submitted and then failed is a normal 200 result, because something really ran.
    if (outcome.tool.status === "refused") {
      return NextResponse.json(
        { error: outcome.tool.error ?? "That tool could not be run.", tool: outcome.tool },
        { status: 403 },
      );
    }
    if (outcome.tool.status === "invalid") {
      return NextResponse.json(
        { error: outcome.tool.error ?? "Those tool arguments are not valid.", tool: outcome.tool },
        { status: 400 },
      );
    }
    const bound = outcome.result === undefined ? null : boundDirectResult(outcome.result);
    return NextResponse.json({
      tool: outcome.tool,
      answer: outcome.answer,
      source: outcome.source,
      sourceLabel: outcome.sourceLabel,
      notice: outcome.notice,
      result: bound,
    });
  } catch (err) {
    log.error("direct_tool_run_failed", { error: err });
    return NextResponse.json({ error: "The tool could not be run. Please try again." }, { status: 500 });
  }
}
