import { NextResponse } from "next/server";
import { createFallbackTask, getAssignedFallbackTask, getEmployeeSession, getFallbackManagerDepartment, listFallbackDepartmentEmployees, listFallbackDepartmentTasks, transitionFallbackTask } from "@/features/employee";
import { isEmployeeViewEnabled } from "@/features/employee";
import { normalizeDepartment, sameDepartmentScope } from "@/features/employee";
import { takeRateLimitSlot } from "@/features/identity";
import { canTransitionFallbackTask, parseEmployeeFallbackCreate, parseEmployeeFallbackUpdate } from "@/features/employee";

export const dynamic = "force-dynamic";
const MAX_BODY_BYTES = 8192;
/** N3.2: durable per-account window (SQLite bucket), not process memory. */
async function allowRequest(accountId: number): Promise<boolean> {
  const { allowed } = await takeRateLimitSlot({
    scope: "employee-fallback",
    identity: String(accountId),
    limit: 30,
    windowMs: 60_000,
  });
  return allowed;
}

async function readJson(request: Request): Promise<unknown | null> {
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
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function GET() {
  if (!isEmployeeViewEnabled()) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const session = await getEmployeeSession();
  if (!session || session.mustChangePassword) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const department = await getFallbackManagerDepartment(session.bot.id, session.department);
  if (!department) return NextResponse.json({ error: "Management access is required." }, { status: 403 });
  if (!(await allowRequest(session.accountId))) return NextResponse.json({ error: "Too many requests." }, { status: 429 });

  const [employees, rows] = await Promise.all([
    listFallbackDepartmentEmployees(department),
    listFallbackDepartmentTasks(department),
  ]);
  return NextResponse.json({
    employees: employees.map(({ agentId: _agentId, ...employee }) => employee),
    tasks: rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() })),
  }, { headers: { "cache-control": "no-store" } });
}

export async function POST(request: Request) {
  if (!isEmployeeViewEnabled()) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const session = await getEmployeeSession();
  if (!session || session.mustChangePassword) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const department = await getFallbackManagerDepartment(session.bot.id, session.department);
  if (!department) return NextResponse.json({ error: "Management access is required." }, { status: 403 });
  if (!(await allowRequest(session.accountId))) return NextResponse.json({ error: "Too many requests." }, { status: 429 });

  const input = parseEmployeeFallbackCreate(await readJson(request));
  if (!input) return NextResponse.json({ error: "Provide an employee, a 3–120 character title and 3–1600 character details." }, { status: 400 });
  const employees = await listFallbackDepartmentEmployees(department);
  const target = employees.find((employee) => employee.accountId === input.assignedAccountId);
  if (!target) return NextResponse.json({ error: "That employee is not active in your department." }, { status: 404 });
  const created = await createFallbackTask({
    createdByAccountId: session.accountId,
    createdByRatihAgentId: session.bot.id,
    assignedAccountId: target.accountId,
    assignedRatihAgentId: target.agentId,
    department,
    title: input.title,
    details: input.details,
  });
  if (!created) return NextResponse.json({ error: "Could not queue the handoff." }, { status: 500 });
  return NextResponse.json({ ok: true, id: created.id, status: "pending" }, { status: 201, headers: { "cache-control": "no-store" } });
}

export async function PATCH(request: Request) {
  if (!isEmployeeViewEnabled()) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const session = await getEmployeeSession();
  if (!session || session.mustChangePassword) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  if (!(await allowRequest(session.accountId))) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  const input = parseEmployeeFallbackUpdate(await readJson(request));
  if (!input) return NextResponse.json({ error: "Invalid handoff update." }, { status: 400 });

  const task = await getAssignedFallbackTask(input.taskId, session.accountId);
  if (!task) return NextResponse.json({ error: "Handoff not found." }, { status: 404 });
  if (!canTransitionFallbackTask(task.status, input.status)) return NextResponse.json({ error: "Handoff status cannot move backwards or skip acknowledgement." }, { status: 409 });
  if (task.status === "completed") {
    if (input.status === "completed" && input.response === task.employeeResponse) return NextResponse.json({ ok: true, status: task.status });
    return NextResponse.json({ error: "Completed handoffs cannot be changed." }, { status: 409 });
  }
  if (task.status === input.status) return NextResponse.json({ ok: true, status: task.status });
  if (input.status === "completed" && task.status !== "acknowledged") return NextResponse.json({ error: "Acknowledge this handoff before completing it." }, { status: 409 });

  const nextStatus = input.status;
  const updated = await transitionFallbackTask({
    taskId: task.id,
    accountId: session.accountId,
    agentId: session.bot.id,
    currentStatus: task.status,
    nextStatus,
    response: input.response,
    previousResponse: task.employeeResponse,
  });
  if (!updated) return NextResponse.json({ error: "Handoff changed; refresh and try again." }, { status: 409 });
  return NextResponse.json({ ok: true, status: nextStatus }, { headers: { "cache-control": "no-store" } });
}
