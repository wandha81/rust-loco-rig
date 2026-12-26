import { NextResponse } from "next/server";
import { getEmployeeSession, getSwarmDepartmentEmployees, getSwarmManagerContext, getSwarmReservedAgentIds, getSwarmCurrentMappings, createSwarmMapping, revokeSwarmMapping, recordSwarmModelConfiguration, recordSwarmTaskDispatch } from "@/features/employee";
import { isEmployeeViewEnabled } from "@/features/employee";
import { takeRateLimitSlot } from "@/features/identity";
import { AgentSwarmError, dispatchSwarmTask, isSwarmAdvisoryDispatchEnabled, listSwarmAgents, updateSwarmAgentModel } from "@/features/employee/infrastructure/agent-swarm";;

export const dynamic = "force-dynamic";
const MAX_BODY_BYTES = 4096;

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return null;
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_BODY_BYTES) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

function errorResponse(error: unknown) {
  if (error instanceof AgentSwarmError) {
    if (error.category === "not_configured") return NextResponse.json({ error: "Agent Swarm is not configured." }, { status: 503 });
    if (error.category === "rejected") return NextResponse.json({ error: "Agent Swarm refused the request." }, { status: 502 });
    return NextResponse.json({ error: "Agent Swarm is unavailable." }, { status: 503 });
  }
  return NextResponse.json({ error: "Agent Swarm request failed." }, { status: 503 });
}

/** N3.2: durable per-account window (SQLite bucket), not process memory. */
async function allowOperation(accountId: number): Promise<boolean> {
  const { allowed } = await takeRateLimitSlot({
    scope: "employee-swarm",
    identity: String(accountId),
    limit: 12,
    windowMs: 60_000,
  });
  return allowed;
}

export async function GET() {
  if (!isEmployeeViewEnabled()) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const session = await getEmployeeSession();
  if (!session || session.mustChangePassword) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const manager = await getSwarmManagerContext(session.accountId, session.bot.id, session.department);
  if (!manager) return NextResponse.json({ error: "Management access is required." }, { status: 403 });
  if (!(await allowOperation(session.accountId))) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  let allAgents: Awaited<ReturnType<typeof listSwarmAgents>> = [];
  let runtimeStatus: "connected" | "unavailable" | "setup_required" = "connected";
  try {
    allAgents = await listSwarmAgents();
  } catch (error) {
    runtimeStatus = error instanceof AgentSwarmError && error.category === "not_configured" ? "setup_required" : "unavailable";
  }
  try {
    const [employees, mappings, reservedIds] = await Promise.all([
      getSwarmDepartmentEmployees(manager.department),
      getSwarmCurrentMappings(manager.department),
      getSwarmReservedAgentIds(),
    ]);
    const availableAgents = allAgents.filter((agent) => !reservedIds.has(agent.id));
    const externalById = new Map(allAgents.map((agent) => [agent.id, agent]));
    return NextResponse.json({
      department: manager.department,
      runtimeStatus,
      dispatchEnabled: isSwarmAdvisoryDispatchEnabled(),
      availableAgents: availableAgents.map((agent) => ({
        id: agent.id,
        name: agent.name,
        role: agent.role,
        status: agent.status,
        harnessProvider: agent.harnessProvider,
        model: agent.model,
      })),
      employees: employees.map(({ accountId, fullName, ratihAgentId, ratihAgentName }) => ({ accountId, fullName, ratihAgentId, ratihAgentName, isCurrent: accountId === session.accountId })),
      mappings: mappings.map((mapping) => ({
        id: mapping.id,
        accountId: mapping.accountId,
        employeeName: mapping.employeeName,
        ratihAgentId: mapping.ratihAgentId,
        ratihAgentName: mapping.ratihAgentName,
        swarmAgentId: mapping.swarmAgentId,
        swarmAgentName: externalById.get(mapping.swarmAgentId)?.name ?? "External agent",
        role: mapping.role,
        modelLabel: mapping.modelLabel,
        status: externalById.get(mapping.swarmAgentId)?.status ?? "unavailable",
        harnessProvider: externalById.get(mapping.swarmAgentId)?.harnessProvider ?? "",
        model: externalById.get(mapping.swarmAgentId)?.model ?? "",
      })),
      minimumWorkers: 3,
    }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}

async function handleMapAction(body: Record<string, unknown>, session: NonNullable<Awaited<ReturnType<typeof getEmployeeSession>>>, manager: NonNullable<Awaited<ReturnType<typeof getSwarmManagerContext>>>): Promise<Response> {
  const swarmAgentId = typeof body.swarmAgentId === "string" ? body.swarmAgentId.trim() : "";
  const employeeAccountId = Number(body.employeeAccountId);
  const role = body.role === "lead" ? "lead" : "worker";
  if (!swarmAgentId || swarmAgentId.length > 120 || !Number.isInteger(employeeAccountId)) {
    return NextResponse.json({ error: "Choose an Agent Swarm agent and an employee in your department." }, { status: 400 });
  }
  try {
    const [externalAgents, employees, mappings, reservedIds] = await Promise.all([
      listSwarmAgents(),
      getSwarmDepartmentEmployees(manager.department),
      getSwarmCurrentMappings(manager.department),
      getSwarmReservedAgentIds(),
    ]);
    const target = employees.find((employee) => employee.accountId === employeeAccountId);
    const external = externalAgents.find((agent) => agent.id === swarmAgentId);
    if (!target || !external) return NextResponse.json({ error: "That agent or employee is not available in your department." }, { status: 404 });
    if ((role === "lead" && external.role !== "lead") || (role === "worker" && external.role === "lead")) {
      return NextResponse.json({ error: "Agent role does not match this mapping." }, { status: 400 });
    }
    if (role === "lead" && employeeAccountId !== session.accountId) return NextResponse.json({ error: "Only your own management bot can be the department lead." }, { status: 400 });
    if (role === "worker" && employeeAccountId === session.accountId) return NextResponse.json({ error: "Choose another employee for a worker mapping." }, { status: 400 });
    if (reservedIds.has(swarmAgentId) || mappings.some((row) => row.accountId === employeeAccountId)) {
      return NextResponse.json({ error: "That swarm agent or employee is already mapped." }, { status: 409 });
    }
    const created = await createSwarmMapping({
      employeeAccountId: target.accountId,
      ratihAgentId: target.ratihAgentId,
      swarmAgentId,
      role,
      modelLabel: external.model ? `${external.harnessProvider || external.provider} · ${external.model}` : "",
      actorEmployeeAccountId: session.accountId,
      actorRatihAgentId: session.bot.id,
    });
    return NextResponse.json({ id: created?.id, ok: true }, { status: 201, headers: { "cache-control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}

async function handleUnmapAction(body: Record<string, unknown>, session: NonNullable<Awaited<ReturnType<typeof getEmployeeSession>>>, manager: NonNullable<Awaited<ReturnType<typeof getSwarmManagerContext>>>): Promise<Response> {
  const mappingId = Number(body.mappingId);
  if (!Number.isInteger(mappingId)) return NextResponse.json({ error: "Invalid mapping." }, { status: 400 });
  const mapping = (await getSwarmCurrentMappings(manager.department)).find((row) => row.id === mappingId && row.isActive);
  if (!mapping) return NextResponse.json({ error: "That department mapping was not found." }, { status: 404 });
  await revokeSwarmMapping({
    mappingId: mapping.id,
    ratihAgentId: mapping.ratihAgentId,
    actorEmployeeAccountId: session.accountId,
    actorRatihAgentId: session.bot.id,
  });
  return NextResponse.json({ ok: true }, { headers: { "cache-control": "no-store" } });
}

export async function POST(request: Request) {
  if (!isEmployeeViewEnabled()) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const session = await getEmployeeSession();
  if (!session || session.mustChangePassword) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const manager = await getSwarmManagerContext(session.accountId, session.bot.id, session.department);
  if (!manager) return NextResponse.json({ error: "Management access is required." }, { status: 403 });
  if (!(await allowOperation(session.accountId))) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  const body = await readJson(request);
  if (!body || typeof body.action !== "string") return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  if (body.action === "map") return handleMapAction(body, session, manager);
  if (body.action === "unmap") return handleUnmapAction(body, session, manager);
  if (body.action === "configure") {
    const swarmAgentId = typeof body.swarmAgentId === "string" ? body.swarmAgentId.trim() : "";
    const harnessProvider = typeof body.harnessProvider === "string" ? body.harnessProvider : "";
    const model = typeof body.model === "string" ? body.model.trim() : "";
    if (!swarmAgentId || !model || model.length > 120 || !harnessProvider) return NextResponse.json({ error: "Choose a supported model and harness." }, { status: 400 });
    try {
      const mapping = (await getSwarmCurrentMappings(manager.department)).find((row) => row.swarmAgentId === swarmAgentId && row.isActive);
      if (!mapping) return NextResponse.json({ error: "That agent is not mapped to your department." }, { status: 404 });
      await updateSwarmAgentModel(swarmAgentId, harnessProvider, model);
      await recordSwarmModelConfiguration({
        mappingId: mapping.id,
        ratihAgentId: mapping.ratihAgentId,
        actorEmployeeAccountId: session.accountId,
        actorRatihAgentId: session.bot.id,
        modelLabel: `${harnessProvider} · ${model}`,
      });
      return NextResponse.json({ ok: true }, { headers: { "cache-control": "no-store" } });
    } catch (error) {
      return errorResponse(error);
    }
  }

  if (body.action === "dispatch") {
    if (!isSwarmAdvisoryDispatchEnabled()) return NextResponse.json({ error: "Advisory dispatch is disabled until the isolated runtime has a verified read-only policy." }, { status: 503 });
    const swarmAgentId = typeof body.swarmAgentId === "string" ? body.swarmAgentId.trim() : "";
    const task = typeof body.task === "string" ? body.task.trim() : "";
    if (!swarmAgentId || task.length < 3 || task.length > 1000) return NextResponse.json({ error: "Task must be 3–1000 characters." }, { status: 400 });
    try {
      const departmentMappings = await getSwarmCurrentMappings(manager.department);
      const mapping = departmentMappings.find((row) => row.swarmAgentId === swarmAgentId && row.role === "worker" && row.isActive);
      if (!mapping) return NextResponse.json({ error: "That worker is not mapped to your department." }, { status: 404 });
      const hasLead = departmentMappings.some((row) => row.accountId === session.accountId && row.role === "lead");
      const workers = departmentMappings.filter((row) => row.role === "worker");
      const modelIds = new Set(workers.map((row) => row.modelLabel.split(" · ").at(-1)?.trim().toLocaleLowerCase("en-US")).filter((model): model is string => Boolean(model)));
      if (!hasLead || workers.length < 3 || modelIds.size < 3) {
        return NextResponse.json({ error: "Map your department lead and at least three workers, each configured with a distinct model, before dispatch." }, { status: 409 });
      }
      const taskId = await dispatchSwarmTask(swarmAgentId, task);
      await recordSwarmTaskDispatch({
        actorEmployeeAccountId: session.accountId,
        actorRatihAgentId: session.bot.id,
        targetRatihAgentId: mapping.ratihAgentId,
        externalTaskId: taskId,
      });
      return NextResponse.json({ ok: true, taskId }, { status: 202, headers: { "cache-control": "no-store" } });
    } catch (error) {
      return errorResponse(error);
    }
  }

  return NextResponse.json({ error: "Unknown operation." }, { status: 400 });
}
